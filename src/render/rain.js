import * as THREE from 'three';

const DROP_COUNT = 1400;
const VOLUME_W = 220;
const VOLUME_H = 110;

export function createRain(scene) {
  const offsets = new Float32Array(DROP_COUNT * 3);
  for (let i = 0; i < DROP_COUNT; i++) {
    offsets[i * 3] = (Math.random() - 0.5) * VOLUME_W;
    offsets[i * 3 + 1] = Math.random() * VOLUME_H;
    offsets[i * 3 + 2] = (Math.random() - 0.5) * VOLUME_W;
  }

  const positions = new Float32Array(DROP_COUNT * 6);
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attr);
  geometry.setDrawRange(0, 0);

  const material = new THREE.LineBasicMaterial({
    color: 0xaad8ff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false
  });
  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);

  let userVisible = true;

  function update(dt, rainIntensity, windSpeed = 0, windDir = 0, center = { x: 0, z: 0 }) {
    const intensity = Math.max(0, Math.min(1, rainIntensity ?? 0));
    if (!userVisible || intensity <= 0.01) {
      mesh.visible = false;
      return;
    }

    const active = Math.floor(DROP_COUNT * (0.25 + intensity * 0.75));
    const fallSpeed = 48 + intensity * 26;
    const rad = (windDir * Math.PI) / 180;
    const windMs = windSpeed / 3.6;
    const wx = Math.sin(rad) * windMs * 0.55;
    const wz = -Math.cos(rad) * windMs * 0.55;
    const streakLen = 2.4 + intensity * 2.2;
    const halfW = VOLUME_W * 0.5;
    const invFall = streakLen / fallSpeed;

    mesh.visible = true;
    material.opacity = 0.18 + intensity * 0.42;
    geometry.setDrawRange(0, active * 2);

    const cx = center?.x ?? 0;
    const cz = center?.z ?? 0;

    for (let i = 0; i < active; i++) {
      const o = i * 3;
      let lx = offsets[o] + wx * dt;
      let ly = offsets[o + 1] - fallSpeed * dt;
      let lz = offsets[o + 2] + wz * dt;

      if (ly < 0) ly += VOLUME_H;
      if (lx > halfW) lx -= VOLUME_W;
      else if (lx < -halfW) lx += VOLUME_W;
      if (lz > halfW) lz -= VOLUME_W;
      else if (lz < -halfW) lz += VOLUME_W;

      offsets[o] = lx;
      offsets[o + 1] = ly;
      offsets[o + 2] = lz;

      const p = i * 6;
      const x1 = cx + lx;
      const y1 = ly;
      const z1 = cz + lz;
      positions[p] = x1;
      positions[p + 1] = y1;
      positions[p + 2] = z1;
      positions[p + 3] = x1 - wx * invFall;
      positions[p + 4] = y1 + streakLen;
      positions[p + 5] = z1 - wz * invFall;
    }
    attr.needsUpdate = true;
  }

  function setVisible(visible) {
    userVisible = Boolean(visible);
    if (!userVisible) mesh.visible = false;
  }

  function clear() {
    mesh.visible = false;
  }

  return { mesh, update, setVisible, clear };
}
