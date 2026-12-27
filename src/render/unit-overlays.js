import * as THREE from 'three';
import { TRUCK_CANNON_RANGE } from '../game/ground-fleet.js';
import { GROUND_TOOLS } from '../game/ground-route.js';

const RING_SEGMENTS = 48;
const MAX_ROUTE_POINTS = 512;

function makeTerrainLine(color, opacity, renderOrder = 18) {
  const geom = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(MAX_ROUTE_POINTS * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', pos);
  geom.setDrawRange(0, 0);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
  const line = new THREE.Line(geom, mat);
  line.frustumCulled = false;
  line.renderOrder = renderOrder;
  return line;
}

function setLinePoints(line, coords) {
  const count = Math.floor(coords.length / 3);
  let pos = line.geometry.attributes.position;
  if (count > pos.count) {
    const nextCap = Math.max(count, pos.count * 2);
    pos = new THREE.BufferAttribute(new Float32Array(nextCap * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    line.geometry.setAttribute('position', pos);
  }
  pos.array.set(coords);
  pos.needsUpdate = true;
  line.geometry.setDrawRange(0, count);
}

function makeRangeRing(color, opacity, renderOrder = 17) {
  const geom = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(RING_SEGMENTS * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', pos);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
  const loop = new THREE.LineLoop(geom, mat);
  loop.visible = false;
  loop.frustumCulled = false;
  loop.renderOrder = renderOrder;
  return loop;
}

function updateRangeRing(loop, cx, cz, radius, sampleHeight) {
  const pos = loop.geometry.attributes.position;
  for (let i = 0; i < RING_SEGMENTS; i++) {
    const angle = (i / RING_SEGMENTS) * Math.PI * 2;
    const x = cx + Math.cos(angle) * radius;
    const z = cz + Math.sin(angle) * radius;
    pos.setXYZ(i, x, sampleHeight(x, z) + 0.9, z);
  }
  pos.needsUpdate = true;
  loop.visible = true;
}

export function createUnitOverlays(scene, sampleHeight) {
  const routeLines = new Map();
  const selectedRing = makeRangeRing(0x55e6c1, 0.72, 18);
  const hoverRing = makeRangeRing(0x55e6c1, 0.42, 17);
  const approachLine = makeTerrainLine(0xffffff, 0.75, 19);
  approachLine.visible = false;
  scene.add(selectedRing, hoverRing, approachLine);

  function removeRouteLine(id) {
    const line = routeLines.get(id);
    if (!line) return;
    scene.remove(line);
    line.geometry.dispose();
    line.material.dispose();
    routeLines.delete(id);
  }

  function showApproach(points, tool) {
    if (!points || points.length < 2) {
      approachLine.visible = false;
      return;
    }
    const coords = [];
    for (const p of points) {
      coords.push(p.x, sampleHeight(p.x, p.z) + 1.05, p.z);
    }
    setLinePoints(approachLine, coords);
    approachLine.material.color.setHex(GROUND_TOOLS[tool]?.color ?? 0xffffff);
    approachLine.visible = true;
  }

  function hideApproach() {
    approachLine.visible = false;
  }

  function update(units, selectedUnitId, hoverTruckPoint) {
    const activeIds = new Set();
    for (const [id, unit] of units) {
      const hasCurrentPath = unit.path && unit.next < unit.path.length && unit.status !== 'idle' && unit.status !== 'defending';
      const hasQueue = (unit.queuedOrders?.length ?? 0) > 0;
      if (!hasCurrentPath && !hasQueue) {
        continue;
      }
      activeIds.add(id);
      let line = routeLines.get(id);
      if (!line) {
        line = makeTerrainLine(GROUND_TOOLS[unit.tool].color, 0.42, 18);
        scene.add(line);
        routeLines.set(id, line);
      }
      const coords = [unit.x, sampleHeight(unit.x, unit.z) + 0.95, unit.z];
      if (hasCurrentPath) {
        for (let i = unit.next; i < unit.path.length; i++) {
          const p = unit.path[i];
          coords.push(p.x, sampleHeight(p.x, p.z) + 0.95, p.z);
        }
      }
      if (hasQueue) {
        for (const order of unit.queuedOrders) {
          for (const p of order.path) {
            coords.push(p.x, sampleHeight(p.x, p.z) + 0.95, p.z);
          }
        }
      }
      setLinePoints(line, coords);
      const isSelected = id === selectedUnitId;
      line.material.color.setHex(unit.status === 'refilling' ? 0x38d9f5 : GROUND_TOOLS[unit.tool].color);
      line.material.opacity = isSelected ? 0.95 : 0.42;
    }

    for (const id of [...routeLines.keys()]) {
      if (!activeIds.has(id)) removeRouteLine(id);
    }

    const selected = selectedUnitId ? units.get(selectedUnitId) : null;
    if (selected && selected.tool === 'truck') {
      updateRangeRing(selectedRing, selected.x, selected.z, TRUCK_CANNON_RANGE, sampleHeight);
    } else {
      selectedRing.visible = false;
    }

    if (hoverTruckPoint) {
      updateRangeRing(hoverRing, hoverTruckPoint.x, hoverTruckPoint.z, TRUCK_CANNON_RANGE, sampleHeight);
    } else {
      hoverRing.visible = false;
    }
  }

  function clear() {
    for (const id of [...routeLines.keys()]) removeRouteLine(id);
    selectedRing.visible = false;
    hoverRing.visible = false;
    approachLine.visible = false;
  }

  return { update, showApproach, hideApproach, clear };
}
