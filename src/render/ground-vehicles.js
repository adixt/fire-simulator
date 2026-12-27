import * as THREE from 'three';
import { GROUND_TOOLS } from '../game/ground-route.js';
import { bridgeDeckHeight } from './bridges.js';

const JET_SEGMENTS = 12;

function buildModel(tool) {
  const mesh = new THREE.Group();
  const dozer = tool === 'firebreak';
  const paint = new THREE.MeshStandardMaterial({ color: dozer ? 0xf0af32 : 0xb92825, roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x26292a, roughness: 0.94 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x416376, roughness: 0.26 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a9b9e, roughness: 0.54 });
  const signal = new THREE.MeshBasicMaterial({ color: GROUND_TOOLS[tool].color });

  function part(geometry, material, x, y, z) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    mesh.add(object);
    return object;
  }

  function box(material, width, height, length, x, y, z) {
    return part(new THREE.BoxGeometry(width, height, length), material, x, y, z);
  }

  if (dozer) {
    for (const x of [-1.17, 1.17]) box(dark, 0.8, 0.75, 4.5, x, 0.45, -0.2);
    box(paint, 2.6, 0.95, 4.2, 0, 1.0, -0.2);
    box(glass, 1.65, 1.05, 1.5, 0, 1.85, -0.65);
    box(paint, 1.8, 0.2, 1.68, 0, 2.4, -0.65);
    box(metal, 3.6, 1.05, 0.30, 0, 0.68, 2.48).rotation.x = -0.27;
  } else {
    box(dark, 2.25, 0.45, 5.3, 0, 0.7, 0);
    box(paint, 2.25, 1.65, 2.1, 0, 1.53, 1.62);
    box(glass, 1.9, 0.67, 0.08, 0, 1.91, 2.69);
    box(metal, 2.14, 1.32, 2.88, 0, 1.46, -1.12);
    box(paint, 2.25, 0.30, 2.98, 0, 2.18, -1.12);
    for (const x of [-1.13, 1.13]) {
      for (const z of [-1.75, 1.7]) {
        part(new THREE.CylinderGeometry(0.52, 0.52, 0.38, 10), dark, x, 0.54, z).rotation.z = Math.PI / 2;
      }
    }
  }
  box(signal, 0.62, 0.22, 0.28, 0, dozer ? 2.62 : 2.49, dozer ? -0.54 : 1.55);

  let jet = null;
  if (!dozer) {
    const geom = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array((JET_SEGMENTS + 1) * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', pos);
    const mat = new THREE.LineBasicMaterial({ color: 0x7beeff, transparent: true, opacity: 0.92 });
    jet = new THREE.Line(geom, mat);
    jet.visible = false;
    jet.frustumCulled = false;
  }
  return { mesh, signal, jet };
}

function disposeEntry({ mesh, jet }) {
  for (const part of mesh.children) part.geometry.dispose();
  for (const material of new Set(mesh.children.map(part => part.material))) material.dispose();
  if (jet) {
    jet.geometry.dispose();
    jet.material.dispose();
  }
}

export function createGroundVehicles(scene, sampleHeight, getBridges = () => []) {
  const models = new Map();

  function update(units) {
    const bridges = getBridges();
    for (const [id, entry] of models) {
      if (units.has(id)) continue;
      scene.remove(entry.mesh);
      if (entry.jet) scene.remove(entry.jet);
      disposeEntry(entry);
      models.delete(id);
    }

    for (const [id, unit] of units) {
      if (!models.has(id)) {
        const model = buildModel(unit.tool);
        model.mesh.userData.unitId = id;
        for (const part of model.mesh.children) part.userData.unitId = id;
        models.set(id, model);
        scene.add(model.mesh);
        if (model.jet) scene.add(model.jet);
      }
      const { mesh, signal, jet } = models.get(id);
      const y = bridgeDeckHeight(bridges, unit.x, unit.z, sampleHeight) ?? sampleHeight(unit.x, unit.z);
      mesh.position.set(unit.x, y, unit.z);
      mesh.rotation.y = unit.heading;
      signal.color.setHex(
        unit.status === 'cut-off' ? 0xff4040
          : unit.status === 'no-water' ? 0xff5e3a
          : unit.status === 'blocked' ? 0xff8238
          : (unit.status === 'refilling' || unit.status === 'defending') ? 0x38d9f5
          : GROUND_TOOLS[unit.tool].color
      );

      if (jet) {
        if (unit.sprayTarget) {
          const sx = unit.x;
          const sy = y + 2.35;
          const sz = unit.z;
          const tx = unit.sprayTarget.x;
          const ty = sampleHeight(tx, unit.sprayTarget.z) + 1.0;
          const tz = unit.sprayTarget.z;
          const dist = Math.hypot(tx - sx, tz - sz);
          const arcHeight = Math.min(7.5, Math.max(2.0, dist * 0.28));
          const pos = jet.geometry.attributes.position;
          for (let i = 0; i <= JET_SEGMENTS; i++) {
            const t = i / JET_SEGMENTS;
            const px = sx + (tx - sx) * t;
            const pz = sz + (tz - sz) * t;
            const py = sy + (ty - sy) * t + Math.sin(t * Math.PI) * arcHeight;
            pos.setXYZ(i, px, py, pz);
          }
          pos.needsUpdate = true;
          jet.visible = true;
        } else {
          jet.visible = false;
        }
      }
    }
  }

  function clear() {
    for (const entry of models.values()) {
      scene.remove(entry.mesh);
      if (entry.jet) scene.remove(entry.jet);
      disposeEntry(entry);
    }
    models.clear();
  }

  return {
    update,
    clear,
    getPickables: () => [...models.values()].map(entry => entry.mesh)
  };
}
