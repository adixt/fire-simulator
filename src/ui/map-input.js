import * as THREE from 'three';
import { isAirDropTool } from '../game/air-drop.js';
import { isGroundTool } from '../game/ground-route.js';

const TOOL_KEYS = {
  Digit1: 'ignite', Digit2: 'water', Digit3: 'retardant',
  Digit4: 'firebreak', Digit5: 'truck', Digit6: 'heli', Digit7: 'inspect'
};
const RING_COLORS = {
  ignite: 0xff6b2b, water: 0x38d9f5, retardant: 0xff3b3b,
  firebreak: 0xf5b938, truck: 0x55e6c1, heli: 0x38f5b8, inspect: 0xffffff
};

export function bindMapInput(canvas, {
  scene, camera, getTerrain, getTool, useTool, airDrop, groundOrder,
  dropPreview, groundPreview, selectTool, togglePause,
  previewGroundOrder = null, validateGroundPreview = null, getMaxDropLength = null,
  onCursorHint = () => {}, onHoverPoint = () => {}, onEscape = () => {},
  onCenterCamera = () => {}, onCycleUnit = () => {}, onTogglePrewet = () => {},
  onCycleUnitGroup = () => {}, onToggleFlir = () => {}, onFocusThreat = () => {},
  getPickableUnits = null, onPickUnit = null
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

  function getUnitHit(clientX, clientY) {
    if (!getPickableUnits) return null;
    const pickables = getPickableUnits();
    if (!pickables?.length) return null;
    const rect = canvas.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    const hits = raycaster.intersectObjects(pickables, true);
    for (const hit of hits) {
      let obj = hit.object;
      while (obj) {
        if (obj.userData?.unitId) return obj.userData.unitId;
        obj = obj.parent;
      }
    }
    return null;
  }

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

  function clearHoverFeedback() {
    cursorRing.visible = false;
    onHoverPoint(null);
    if (!gesture) onCursorHint(null);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.shiftKey || gesture) return;
    const tool = getTool();
    const air = isAirDropTool(tool);
    const ground = isGroundTool(tool);
    const pickedUnitId = (!air && tool !== 'ignite' && tool !== 'heli')
      ? getUnitHit(e.clientX, e.clientY)
      : null;
    if (pickedUnitId && tool === 'inspect') {
      onPickUnit?.(pickedUnitId);
      return;
    }
    const pt = getTerrainHit(e.clientX, e.clientY);
    if (!pt) {
      if (pickedUnitId) onPickUnit?.(pickedUnitId);
      return;
    }
    const append = Boolean(ground && (e.altKey || e.ctrlKey || e.metaKey));
    if (air || ground || tool === 'ignite') {
      gesture = {
        pointerId: e.pointerId,
        tool, air, ground, append,
        start: pt, last: pt, points: [pt],
        pickedUnitId,
        startScreen: { x: e.clientX, y: e.clientY }
      };
    }
    if (ground && previewGroundOrder) {
      const info = previewGroundOrder(tool, [pt], { append });
      groundPreview.show([pt], tool, info.valid);
      onCursorHint(info.hint ? { x: e.clientX, y: e.clientY, text: info.hint, isError: !info.valid } : null);
    }
    if (!air && !ground) useTool(tool, pt, false);
  });

  window.addEventListener('pointermove', (e) => {
    if (e.target !== canvas) { clearHoverFeedback(); return; }
    const pt = getTerrainHit(e.clientX, e.clientY);
    if (!pt) { clearHoverFeedback(); return; }

    cursorRing.visible = true;
    cursorRing.position.set(pt.x, pt.y + 0.6, pt.z);
    const activeTool = getTool();
    cursorRing.material.color.setHex(RING_COLORS[activeTool] || 0xffffff);
    cursorRing.scale.setScalar(activeTool === 'heli' ? 1.5 : activeTool === 'truck' ? 1.2 : 1.0);
    onHoverPoint(activeTool === 'truck' ? pt : null);

    if (activeTool === 'inspect') useTool(activeTool, pt, false);
    if (gesture?.pointerId !== e.pointerId) return;
    if (gesture.air) {
      const maxLen = getMaxDropLength ? getMaxDropLength() : Infinity;
      dropPreview.show(gesture.start, pt, gesture.tool, maxLen);
      const rawLen = Math.hypot(pt.x - gesture.start.x, pt.z - gesture.start.z);
      if (rawLen >= 1) {
        const clamped = Number.isFinite(maxLen) && rawLen > maxLen;
        const shown = clamped ? maxLen : rawLen;
        const label = gesture.tool === 'water' ? '✈️ Woda' : '🛩️ Phos-Chek';
        const suffix = Number.isFinite(maxLen)
          ? `${Math.round(shown)} / ${maxLen} m${clamped ? ' (maks.)' : ''}`
          : `${Math.round(shown)} m`;
        onCursorHint({ x: e.clientX, y: e.clientY, text: `${label} • ${suffix}`, isError: false });
      } else {
        onCursorHint(null);
      }
    } else if (gesture.ground) {
      if (pt.distanceTo(gesture.last) >= 3) {
        gesture.points.push(pt);
        gesture.last = pt;
      }
      const previewPoints = [...gesture.points, pt];
      if (previewGroundOrder) {
        const info = previewGroundOrder(gesture.tool, previewPoints, { append: gesture.append });
        groundPreview.show(previewPoints, gesture.tool, info.valid);
        onCursorHint(info.hint ? { x: e.clientX, y: e.clientY, text: info.hint, isError: !info.valid } : null);
      } else {
        const valid = validateGroundPreview ? validateGroundPreview(gesture.tool, previewPoints) : true;
        groundPreview.show(previewPoints, gesture.tool, valid);
      }
    } else if (pt.distanceTo(gesture.last) > 4.2) {
      useTool(gesture.tool, pt, true);
      gesture.last = pt;
    }
  });

  function cancelGesture() {
    gesture = undefined;
    dropPreview.hide();
    groundPreview.hide();
    onCursorHint(null);
    if (previewGroundOrder) previewGroundOrder(null, null);
  }

  window.addEventListener('pointerup', (e) => {
    if (!gesture || gesture.pointerId !== e.pointerId || e.button !== 0) return;
    const { tool, start, air, ground, append, points, pickedUnitId, startScreen } = gesture;
    cancelGesture();
    if ((!air && !ground) || e.target !== canvas) return;
    if (pickedUnitId && ground && startScreen) {
      const movedPx = Math.hypot(e.clientX - startScreen.x, e.clientY - startScreen.y);
      if (movedPx < 6) {
        onPickUnit?.(pickedUnitId);
        return;
      }
      onPickUnit?.(pickedUnitId, { keepSelected: true });
    }
    const end = getTerrainHit(e.clientX, e.clientY);
    if (!end) return;
    if (air) airDrop(tool, start, end);
    else groundOrder(tool, [...points, end], { append });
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
    if (e.code === 'Escape') { cancelGesture(); onEscape(); }
    if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.altKey) onCenterCamera();
    if (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey) onTogglePrewet();
    if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey && !e.altKey) onCycleUnitGroup('firebreak');
    if (e.code === 'KeyT' && !e.ctrlKey && !e.metaKey && !e.altKey) onCycleUnitGroup('truck');
    if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey) onToggleFlir();
    if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) onFocusThreat();
    if (e.code === 'Tab') { e.preventDefault(); onCycleUnit(e.shiftKey ? -1 : 1); }
    if (TOOL_KEYS[e.code]) selectTool(TOOL_KEYS[e.code]);
  });
  window.addEventListener('keyup', (e) => { keysHeld[e.code] = false; });
  window.addEventListener('blur', () => {
    cancelGesture();
    clearHoverFeedback();
    for (const key of Object.keys(keysHeld)) keysHeld[key] = false;
  });
  return { keysHeld, cancelGesture };
}
