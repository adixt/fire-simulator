import * as THREE from 'three';

export function buildAircraftModel(type) {
  const model = new THREE.Group();
  const water = type === 'water';
  const paint = new THREE.MeshStandardMaterial({ color: water ? 0xf6c02f : 0xe84830, roughness: 0.43 });
  const trim = new THREE.MeshStandardMaterial({ color: water ? 0xd93e2e : 0xf0f4f8, roughness: 0.50 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x294556, roughness: 0.25 });

  function box(material, width, height, length, x, y, z) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), material);
    part.position.set(x, y, z);
    model.add(part);
  }

  box(paint, 1.85, 1.55, 9.2, 0, 0, 0);
  box(glass, 1.58, 0.5, 1.7, 0, 0.9, 2.8);
  box(paint, 13.5, 0.36, 2.1, 0, 0.61, 0.2);
  box(trim, 4.2, 0.25, 1.28, 0, 1.3, -4.1);
  box(trim, 0.32, 1.75, 1.39, 0, 1.32, -4.0);
  if (water) {
    box(trim, 1.37, 0.38, 6.4, 0, -0.75, 0.2);
    for (const x of [-3.1, 3.1]) {
      box(trim, 1.15, 0.90, 2.5, x, 0.55, 0.55);
      box(glass, 0.15, 1.55, 0.15, x, 0.55, 1.88);
      box(glass, 1.55, 0.15, 0.15, x, 0.55, 1.88);
    }
    for (const x of [-5.9, 5.9]) {
      box(trim, 0.50, 0.48, 1.9, x, -0.22, 0.26);
    }
  }
  return model;
}
