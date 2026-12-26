import * as THREE from 'three';
import { isAirDropTool } from '../game/air-drop.js';
import { isGroundTool } from '../game/ground-route.js';

const TOOL_KEYS = { Digit1: 'ignite', Digit2: 'water', Digit3: 'retardant', Digit4: 'firebreak', Digit5: 'truck', Digit6: 'inspect' };
const RING_COLORS = {
  ignite: 0xff6b2b, water: 0x38d9f5, retardant: 0xff3b3b,
  firebreak: 0xf5b938, truck: 0x55e6c1, inspect: 0xffffff
};

export function bindMapInput(canvas, {
  scene, camera, getTerrain, getTool, useTool, airDrop, groundOrder,
  dropPreview, groundPreview, selectTool, togglePause,
  validateGroundPreview = null, getMaxDropLength = null
}) {
  let gesture;
  const cursorRing = new THREE.Mesh(
    new THREE.RingGeometry(4.2, 5.1, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff6b2b, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false })
  );
  cursorRing.visible = false;
  scene.add(cursorRing);

  const raycaster = new THREE.Raycaster();
  const mouseNDC = new THREE.Vector2();

  function getTerrainHit(clientX, clientY) {
    const terrainMesh = getTerrain();
    if (!terrainMesh) return null;
    const rect = canvas.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    const hits = raycaster.intersectObject(terrainMesh);
    return hits.length ? hits[0].point : null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.shiftKey || gesture) return;
    const pt = getTerrainHit(e.clientX, e.clientY);
    if (!pt) return;
    const tool = getTool();
    const air = isAirDropTool(tool);
    const ground = isGroundTool(tool);
    if (air || ground || tool === 'ignite') {
      gesture = { pointerId: e.pointerId, tool, air, ground, start: pt, last: pt, points: [pt] };
    }
    if (!air && !ground) useTool(tool, pt, false);
  });

  window.addEventListener('pointermove', (e) => {
    if (e.target !== canvas) { cursorRing.visible = false; return; }
    const pt = getTerrainHit(e.clientX, e.clientY);
    if (!pt) { cursorRing.visible = false; return; }

    cursorRing.visible = true;
    cursorRing.position.set(pt.x, pt.y + 0.6, pt.z);
    const activeTool = getTool();
    cursorRing.material.color.setHex(RING_COLORS[activeTool] || 0xffffff);
    cursorRing.scale.setScalar(activeTool === 'truck' ? 1.2 : 1.0);

    if (activeTool === 'inspect') useTool(activeTool, pt, false);
    if (gesture?.pointerId !== e.pointerId) return;
    if (gesture.air) {
      dropPreview.show(gesture.start, pt, gesture.tool, getMaxDropLength ? getMaxDropLength() : Infinity);
    } else if (gesture.ground) {
      if (pt.distanceTo(gesture.last) >= 3) {
        gesture.points.push(pt);
        gesture.last = pt;
      }
      const previewPoints = [...gesture.points, pt];
      const valid = validateGroundPreview ? validateGroundPreview(gesture.tool, previewPoints) : true;
      groundPreview.show(previewPoints, gesture.tool, valid);
    } else if (pt.distanceTo(gesture.last) > 4.2) {
      useTool(gesture.tool, pt, true);
      gesture.last = pt;
    }
  });

  function cancelGesture() {
    gesture = undefined;
    dropPreview.hide();
    groundPreview.hide();
  }

  window.addEventListener('pointerup', (e) => {
    if (!gesture || gesture.pointerId !== e.pointerId || e.button !== 0) return;
    const { tool, start, air, ground, points } = gesture;
    cancelGesture();
    if ((!air && !ground) || e.target !== canvas) return;
    const end = getTerrainHit(e.clientX, e.clientY);
    if (!end) return;
    if (air) airDrop(tool, start, end);
    else groundOrder(tool, [...points, end]);
  });
  window.addEventListener('pointercancel', e => {
    if (gesture?.pointerId === e.pointerId) cancelGesture();
  });

  const keysHeld = {};
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLElement) {
      if (e.target.matches('input, select, textarea')) return;
      if (e.code === 'Space' && e.target.matches('button')) return;
    }
    keysHeld[e.code] = true;
    if (e.code === 'Space') { e.preventDefault(); togglePause(); }
    if (TOOL_KEYS[e.code]) selectTool(TOOL_KEYS[e.code]);
  });
  window.addEventListener('keyup', (e) => { keysHeld[e.code] = false; });
  window.addEventListener('blur', () => {
    cancelGesture();
    cursorRing.visible = false;
    for (const key of Object.keys(keysHeld)) keysHeld[key] = false;
  });
  return { keysHeld, cancelGesture };
}
