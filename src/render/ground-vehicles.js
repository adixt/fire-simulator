import * as THREE from 'three';
import { GROUND_TOOLS } from '../game/ground-route.js';
import { bridgeDeckHeight } from './bridges.js';

const JET_SEGMENTS = 12;
const JET_DROPLETS = 16;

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

  let blade = null;
  if (dozer) {
    for (const x of [-1.17, 1.17]) box(dark, 0.8, 0.75, 4.5, x, 0.45, -0.2);
    box(paint, 2.6, 0.95, 4.2, 0, 1.0, -0.2);
    box(glass, 1.65, 1.05, 1.5, 0, 1.85, -0.65);
    box(paint, 1.8, 0.2, 1.68, 0, 2.4, -0.65);
    blade = box(metal, 3.6, 1.05, 0.30, 0, 0.68, 2.48);
    blade.rotation.x = -0.27;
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
  let jetDroplets = null;
  if (!dozer) {
    const geom = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array((JET_SEGMENTS + 1) * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', pos);
    const mat = new THREE.LineBasicMaterial({ color: 0x7beeff, transparent: true, opacity: 0.92 });
    jet = new THREE.Line(geom, mat);
    jet.visible = false;
    jet.frustumCulled = false;

    const dropGeom = new THREE.BufferGeometry();
    const dropPos = new THREE.BufferAttribute(new Float32Array(JET_DROPLETS * 3), 3);
    dropPos.setUsage(THREE.DynamicDrawUsage);
    dropGeom.setAttribute('position', dropPos);
    const dropMat = new THREE.PointsMaterial({
      color: 0xdffbff, size: 1.55, transparent: true, opacity: 0.92, depthWrite: false
    });
    jetDroplets = new THREE.Points(dropGeom, dropMat);
    jetDroplets.visible = false;
    jetDroplets.frustumCulled = false;
  }
  return { mesh, signal, blade, jet, jetDroplets };
}

function disposeEntry({ mesh, jet, jetDroplets }) {
  for (const part of mesh.children) part.geometry.dispose();
  for (const material of new Set(mesh.children.map(part => part.material))) material.dispose();
  if (jet) {
    jet.geometry.dispose();
    jet.material.dispose();
  }
  if (jetDroplets) {
    jetDroplets.geometry.dispose();
    jetDroplets.material.dispose();
  }
}

export function createGroundVehicles(scene, sampleHeight, getBridges = () => []) {
  const models = new Map();

  function update(units, timeSec = 0) {
    const bridges = getBridges();
    for (const [id, entry] of models) {
      if (units.has(id)) continue;
      scene.remove(entry.mesh);
      if (entry.jet) scene.remove(entry.jet);
      if (entry.jetDroplets) scene.remove(entry.jetDroplets);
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
        if (model.jetDroplets) scene.add(model.jetDroplets);
      }
      const { mesh, signal, blade, jet, jetDroplets } = models.get(id);
      const y = bridgeDeckHeight(bridges, unit.x, unit.z, sampleHeight) ?? sampleHeight(unit.x, unit.z);
      mesh.position.set(unit.x, y, unit.z);
      mesh.rotation.y = unit.heading;

      const baseHex = unit.status === 'cut-off' ? 0xff4040
        : unit.status === 'no-water' ? 0xff5e3a
        : unit.status === 'blocked' ? 0xff8238
        : (unit.status === 'refilling' || unit.status === 'defending') ? 0x38d9f5
        : GROUND_TOOLS[unit.tool].color;
      const isEmergency = unit.status === 'cut-off' || unit.status === 'blocked' || unit.status === 'no-water';
      const isActive = unit.status !== 'idle';
      signal.color.setHex(baseHex);
      if (isActive && timeSec > 0) {
        const flash = 0.58 + 0.42 * Math.sin(timeSec * (isEmergency ? 14 : 6));
        signal.color.multiplyScalar(flash);
      }

      if (blade) {
        blade.position.y = unit.status === 'working' ? 0.56 + Math.sin(timeSec * 28) * 0.04 : 0.68;
      }

      if (jet) {
        if (unit.sprayTarget) {
          const isPrewet = Boolean(unit.sprayTarget.prewet);
          jet.material.color.setHex(isPrewet ? 0x6cd8f5 : 0x8ef2ff);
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

          if (jetDroplets) {
            jetDroplets.material.color.setHex(isPrewet ? 0xc6f4ff : 0xffffff);
            const dPos = jetDroplets.geometry.attributes.position;
            const perpX = dist > 0.001 ? -(tz - sz) / dist : 0;
            const perpZ = dist > 0.001 ? (tx - sx) / dist : 0;
            for (let i = 0; i < JET_DROPLETS; i++) {
              const phase = (i / JET_DROPLETS + timeSec * 2.6) % 1;
              const spread = Math.sin(i * 2.7 + timeSec * 9) * phase * phase * 0.6;
              const dx = sx + (tx - sx) * phase + perpX * spread;
              const dz = sz + (tz - sz) * phase + perpZ * spread;
              const dy = sy + (ty - sy) * phase + Math.sin(phase * Math.PI) * arcHeight;
              dPos.setXYZ(i, dx, dy, dz);
            }
            dPos.needsUpdate = true;
            jetDroplets.visible = true;
          }
        } else {
          jet.visible = false;
          if (jetDroplets) jetDroplets.visible = false;
        }
      }
    }
  }

  function clear() {
    for (const entry of models.values()) {
      scene.remove(entry.mesh);
      if (entry.jet) scene.remove(entry.jet);
      if (entry.jetDroplets) scene.remove(entry.jetDroplets);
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
