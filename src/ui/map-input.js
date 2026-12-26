import * as THREE from 'three';

const TOOL_KEYS = { Digit1: 'ignite', Digit2: 'water', Digit3: 'retardant', Digit4: 'firebreak', Digit5: 'truck', Digit6: 'inspect' };
const RING_COLORS = {
  ignite: 0xff6b2b, water: 0x38d9f5, retardant: 0xff3b3b,
  firebreak: 0xf5b938, truck: 0x55e6c1, inspect: 0xffffff
};

export function bindMapInput(canvas, { scene, camera, getTerrain, getTool, useTool, selectTool, togglePause }) {
  let isDraggingTool = false;
  let lastDragWorld = null;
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
    mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
    mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    const hits = raycaster.intersectObject(terrainMesh);
    return hits.length ? hits[0].point : null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.shiftKey) return;
    const pt = getTerrainHit(e.clientX, e.clientY);
    if (!pt) return;
    isDraggingTool = true;
    lastDragWorld = pt.clone();
    useTool(pt, false);
  });

  window.addEventListener('pointermove', (e) => {
    if (e.target !== canvas) { cursorRing.visible = false; return; }
    const pt = getTerrainHit(e.clientX, e.clientY);
    if (!pt) { cursorRing.visible = false; return; }

    cursorRing.visible = true;
    cursorRing.position.set(pt.x, pt.y + 0.6, pt.z);
    const activeTool = getTool();
    cursorRing.material.color.setHex(RING_COLORS[activeTool] || 0xffffff);

    if (activeTool === 'inspect') {
      useTool(pt, false);
    } else if (isDraggingTool && (activeTool === 'firebreak' || activeTool === 'ignite' || activeTool === 'truck')) {
      if (!lastDragWorld || pt.distanceTo(lastDragWorld) > 4.2) {
        useTool(pt, true);
        lastDragWorld = pt.clone();
      }
    }
  });

  window.addEventListener('pointerup', () => { isDraggingTool = false; lastDragWorld = null; });

  const keysHeld = {};
  window.addEventListener('keydown', (e) => {
    keysHeld[e.code] = true;
    if (e.code === 'Space') { e.preventDefault(); togglePause(); }
    if (TOOL_KEYS[e.code]) selectTool(TOOL_KEYS[e.code]);
  });
  window.addEventListener('keyup', (e) => { keysHeld[e.code] = false; });
  return keysHeld;
}
