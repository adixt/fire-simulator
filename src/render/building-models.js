import * as THREE from 'three';

const WOOD = 0x9c6c47;
const PLASTER = 0xd9cbb8;
const RED_ROOF = 0x8f3326;
const STEEL = 0x667c80;
const TANK = 0x67a0ad;
const WINDOW = 0x304350;
const BRICK = 0x9b5b4a;

export function createBuildingModels() {
  const materials = new Map();

  function part(group, geometry, color, x, y, z) {
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
    const mesh = new THREE.Mesh(geometry, materials.get(color));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }

  function box(group, color, x, y, z, width, height, depth) {
    return part(group, new THREE.BoxGeometry(width, height, depth), color, x, y, z);
  }

  function roof(group, color, width, depth, base, rise) {
    const profile = new THREE.Shape();
    profile.moveTo(-depth / 2, 0);
    profile.lineTo(0, rise);
    profile.lineTo(depth / 2, 0);
    profile.closePath();
    const geometry = new THREE.ExtrudeGeometry(profile, { depth: width, bevelEnabled: false });
    geometry.translate(0, 0, -width / 2).rotateY(Math.PI / 2);
    part(group, geometry, color, 0, base, 0);
  }

  const build = {
    cabin(group) {
      box(group, PLASTER, 0, 1.8, 0, 5.6, 3.6, 4.2);
      box(group, WOOD, 0, 1.05, 2.12, 1.2, 2.1, 0.1);
      box(group, WINDOW, -1.65, 2, 2.12, 1.05, 0.9, 0.1);
      roof(group, RED_ROOF, 6.1, 4.8, 3.6, 1.8);
    },
    sawmill(group) {
      box(group, WOOD, 0, 2.25, 0, 10.2, 4.5, 6.5);
      box(group, WINDOW, 0, 1.55, 3.27, 4.6, 3.1, 0.1);
      roof(group, STEEL, 10.8, 7.1, 4.5, 1.7);
      box(group, BRICK, 3.6, 5, -1.5, 1.2, 6, 1.2);
      box(group, STEEL, 3.6, 8.05, -1.5, 1.45, 0.28, 1.45);
    },
    tower(group) {
      for (const x of [-1.4, 1.4]) {
        for (const z of [-1.4, 1.4]) box(group, WOOD, x, 4.2, z, 0.42, 8.4, 0.42);
        const brace = box(group, WOOD, x, 3.9, 0, 0.25, 7.8, 0.25);
        brace.rotation.x = x > 0 ? 0.32 : -0.32;
      }
      box(group, WOOD, 0, 7.8, 0, 4.8, 0.4, 4.8);
      box(group, WINDOW, 0, 8.9, 0, 3.6, 2, 3.6);
      roof(group, RED_ROOF, 4.5, 4.5, 9.9, 1.35);
    },
    tank(group) {
      part(group, new THREE.CylinderGeometry(2.7, 2.7, 0.45, 16), STEEL, 0, 0.23, 0);
      part(group, new THREE.CylinderGeometry(2.5, 2.5, 3.8, 16), TANK, 0, 2.35, 0);
      part(group, new THREE.CylinderGeometry(1.95, 2.55, 0.8, 16), STEEL, 0, 4.65, 0);
      for (const x of [-0.38, 0.38]) box(group, STEEL, x, 2.25, 2.54, 0.1, 4.5, 0.1);
      for (let y = 0.45; y < 4.5; y += 0.55) box(group, STEEL, 0, y, 2.54, 0.82, 0.1, 0.1);
    }
  };

  return type => {
    const group = new THREE.Group();
    (build[type] ?? build.cabin)(group);
    return group;
  };
}
