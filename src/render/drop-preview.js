import * as THREE from 'three';

const SECTIONS = 64;

export function createDropPreview(scene, sampleHeight) {
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(((SECTIONS + 1) * 2 + 3) * 3), 3);
  position.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);

  const indices = [];
  for (let i = 0; i < SECTIONS * 2; i += 2) {
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  const arrowIndex = (SECTIONS + 1) * 2;
  indices.push(arrowIndex, arrowIndex + 1, arrowIndex + 2);
  geometry.setIndex(indices);

  const material = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  scene.add(mesh);

  function show(start, end, tool, maxLength = Infinity) {
    let dx = end.x - start.x;
    let dz = end.z - start.z;
    let length = Math.hypot(dx, dz);
    if (length < 1) {
      mesh.visible = false;
      return;
    }

    const dirX = dx / length, dirZ = dz / length;
    if (Number.isFinite(maxLength) && length > maxLength) {
      length = maxLength;
      end = { x: start.x + dirX * maxLength, z: start.z + dirZ * maxLength };
    }
    const arrowLength = Math.min(7, length * 0.35);
    const shaftLength = length - arrowLength;
    for (let i = 0; i <= SECTIONS; i++) {
      const offset = shaftLength * i / SECTIONS;
      const x = start.x + dirX * offset;
      const z = start.z + dirZ * offset;
      putVertex(i * 2, x - dirZ * 0.8, z + dirX * 0.8);
      putVertex(i * 2 + 1, x + dirZ * 0.8, z - dirX * 0.8);
    }
    const x = start.x + dirX * shaftLength;
    const z = start.z + dirZ * shaftLength;
    const arrowWidth = Math.min(3.2, arrowLength * 0.55);
    putVertex(arrowIndex, x - dirZ * arrowWidth, z + dirX * arrowWidth);
    putVertex(arrowIndex + 1, x + dirZ * arrowWidth, z - dirX * arrowWidth);
    putVertex(arrowIndex + 2, end.x, end.z);

    position.needsUpdate = true;
    material.color.setHex(tool === 'water' ? 0x38d9f5 : 0xff5047);
    mesh.visible = true;
  }

  function putVertex(i, x, z) {
    position.setXYZ(i, x, sampleHeight(x, z) + 1, z);
  }

  return { show, hide: () => { mesh.visible = false; } };
}
