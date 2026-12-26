import * as THREE from 'three';

export function bridgeDeckHeight(bridges, x, z, sampleHeight) {
  if (!bridges?.length) return null;
  for (const b of bridges) {
    if (x >= b.minX - 1 && x <= b.maxX + 1 && Math.abs(z - b.z) <= b.halfWidth + 0.5) {
      return Math.max(sampleHeight(b.minX, b.z), sampleHeight(b.maxX, b.z), 2.2) + 0.55;
    }
  }
  return null;
}

export function createBridges(scene) {
  let groups = [];

  function clear() {
    for (const group of groups) {
      scene.remove(group);
      for (const part of group.children) {
        if (part.isMesh) part.geometry.dispose();
      }
      for (const material of new Set(group.children.filter(part => part.isMesh).map(part => part.material))) {
        material.dispose();
      }
    }
    groups = [];
  }

  function build(bridges = [], sampleHeight) {
    clear();
    for (const b of bridges) {
      const group = new THREE.Group();
      const span = b.maxX - b.minX + 2.4;
      const width = b.halfWidth * 2;
      const centerX = (b.minX + b.maxX) * 0.5;
      const deckY = Math.max(sampleHeight(b.minX, b.z), sampleHeight(b.maxX, b.z), 2.2) + 0.55;

      const timber = new THREE.MeshStandardMaterial({ color: 0x8b6742, roughness: 0.88 });
      const railMat = new THREE.MeshStandardMaterial({ color: 0x5c4430, roughness: 0.82 });
      const stone = new THREE.MeshStandardMaterial({ color: 0x6f747c, roughness: 0.94 });

      const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.45, width), timber);
      deck.position.set(centerX, deckY - 0.22, b.z);
      group.add(deck);

      for (const side of [-1, 1]) {
        const railZ = b.z + side * (b.halfWidth - 0.22);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.22, 0.24), railMat);
        rail.position.set(centerX, deckY + 0.95, railZ);
        group.add(rail);

        const postCount = 5;
        for (let p = 0; p < postCount; p++) {
          const px = b.minX - 0.4 + ((span - 1.6) * p) / (postCount - 1);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.15, 0.28), railMat);
          post.position.set(px, deckY + 0.48, railZ);
          group.add(post);

          if (p === 1 || p === 2 || p === 3) {
            const pierH = Math.max(1.2, deckY + 0.4);
            const pier = new THREE.Mesh(new THREE.BoxGeometry(0.55, pierH, 0.55), stone);
            pier.position.set(px, deckY - 0.22 - pierH * 0.5, b.z + side * (b.halfWidth - 0.7));
            group.add(pier);
          }
        }
      }

      for (const endX of [b.minX - 0.8, b.maxX + 0.8]) {
        const abutment = new THREE.Mesh(new THREE.BoxGeometry(1.6, Math.max(1.4, deckY), width + 0.6), stone);
        abutment.position.set(endX, deckY * 0.5 - 0.2, b.z);
        group.add(abutment);
      }

      scene.add(group);
      groups.push(group);
    }
  }

  return { build, clear };
}
