import * as THREE from 'three';

export function createBuildings(scene) {
  let meshes = [];

  function build(buildings, sampleHeightWorld) {
    for (const m of meshes) scene.remove(m);
    meshes = [];

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x8f3326, roughness: 0.65 });

    for (const b of buildings) {
      const g = new THREE.Group();
      const wy = sampleHeightWorld(b.x, b.z);
      const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.6, 4.2), wallMat.clone());
      body.position.y = 1.8;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.5, 4), roofMat.clone());
      roof.position.y = 4.85;
      roof.rotation.y = Math.PI * 0.25;
      g.add(body, roof);
      g.position.set(b.x, wy - 0.3, b.z);
      scene.add(g);
      meshes.push(g);
    }
  }

  function markDestroyed(index) {
    meshes[index].traverse(obj => {
      if (obj.isMesh) obj.material = new THREE.MeshStandardMaterial({ color: 0x1c1715, roughness: 1 });
    });
  }

  return { build, markDestroyed };
}
