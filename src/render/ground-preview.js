import * as THREE from 'three';
import { GROUND_TOOLS, sampleRoute } from '../game/ground-route.js';

export function createGroundPreview(scene, sampleHeight) {
  const material = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false
  });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.visible = false;
  mesh.renderOrder = 20;
  scene.add(mesh);

  function show(points, tool, valid = true) {
    const { path } = sampleRoute(points, 2);
    if (path.length < 2) {
      mesh.visible = false;
      return;
    }
    const vertices = [];
    const indices = [];
    for (let i = 0; i < path.length; i++) {
      const point = path[i];
      const before = path[Math.max(0, i - 1)];
      const after = path[Math.min(path.length - 1, i + 1)];
      const dx = after.x - before.x;
      const dz = after.z - before.z;
      const width = 0.62 / Math.max(0.01, Math.hypot(dx, dz));
      for (const side of [-1, 1]) {
        const x = point.x - dz * width * side;
        const z = point.z + dx * width * side;
        vertices.push(x, sampleHeight(x, z) + 1, z);
      }
      const j = i * 2;
      if (i > 0) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
    }
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry();
    mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    mesh.geometry.setIndex(indices);
    material.color.setHex(valid ? GROUND_TOOLS[tool].color : 0xff4757);
    mesh.visible = true;
  }

  return { show, hide: () => { mesh.visible = false; } };
}
