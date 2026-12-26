import * as THREE from 'three';
import { GROUND_TOOLS } from '../game/ground-route.js';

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
  return { mesh, signal };
}

export function createGroundVehicles(scene, sampleHeight) {
  const models = new Map();

  function update(units) {
    for (const [tool, unit] of units) {
      if (!models.has(tool)) {
        const model = buildModel(tool);
        models.set(tool, model);
        scene.add(model.mesh);
      }
      const { mesh, signal } = models.get(tool);
      mesh.position.set(unit.x, sampleHeight(unit.x, unit.z), unit.z);
      mesh.rotation.y = unit.heading;
      signal.color.setHex(unit.status === 'cut-off' ? 0xff4040 : unit.status === 'blocked' ? 0xff8238 : GROUND_TOOLS[tool].color);
    }
  }

  function clear() {
    for (const { mesh } of models.values()) {
      scene.remove(mesh);
      for (const part of mesh.children) part.geometry.dispose();
      for (const material of new Set(mesh.children.map(part => part.material))) material.dispose();
    }
    models.clear();
  }

  return { update, clear };
}
