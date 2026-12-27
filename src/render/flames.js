import * as THREE from 'three';
import { CELL_SIZE, FLUID_N, GRID_N, HALF_WORLD, TILE_SIZE, TILES_N } from '../config.js';

const MAX_FLAMES = 1600;

export function createFlames(scene, sharedUniforms) {
  const p1 = new THREE.PlaneGeometry(3.2, 5.6);
  p1.translate(0, 2.6, 0);
  const p2 = p1.clone().rotateY(Math.PI * 0.5);
  const geom = new THREE.BufferGeometry();
  const pos1 = p1.attributes.position.array, pos2 = p2.attributes.position.array;
  const uv1 = p1.attributes.uv.array, uv2 = p2.attributes.uv.array;
  const idx1 = p1.index.array, idx2 = p2.index.array;

  const pos = new Float32Array(pos1.length + pos2.length);
  pos.set(pos1, 0); pos.set(pos2, pos1.length);
  const uvs = new Float32Array(uv1.length + uv2.length);
  uvs.set(uv1, 0); uvs.set(uv2, uv1.length);
  const idx = new Uint16Array(idx1.length + idx2.length);
  idx.set(idx1, 0);
  const off = pos1.length / 3;
  for (let i = 0; i < idx2.length; i++) idx[idx1.length + i] = idx2[i] + off;

  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: sharedUniforms.uTime, uViewMode: sharedUniforms.uViewMode },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying float vSeed;
      uniform float uTime;
      void main() {
        vUv = uv;
        vSeed = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.53;
        vec3 p = position;
        float flutter = sin(uTime * 11.0 + vSeed + uv.y * 5.0) * 0.45 * uv.y;
        p.x += flutter;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vSeed;
      uniform float uTime;
      uniform int uViewMode;
      void main() {
        if (uViewMode == 1) discard;
        float x = (vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        float turb = sin(y * 9.0 - uTime * 13.0 + vSeed) * 0.22 * y;
        float shape = 1.0 - smoothstep(0.0, 1.0 - y * 0.72, abs(x + turb));
        shape *= smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.65, 1.0, y));
        if (shape < 0.04) discard;
        vec3 col = mix(vec3(1.1, 0.25, 0.02), vec3(1.5, 1.15, 0.35), pow(shape, 1.4) * (1.0 - y * 0.5));
        gl_FragColor = vec4(col, shape * 0.78);
      }
    `
  });

  const flameMesh = new THREE.InstancedMesh(geom, mat, MAX_FLAMES);
  flameMesh.count = 0;
  flameMesh.frustumCulled = false;
  scene.add(flameMesh);

  const flameTransform = new THREE.Object3D();

  function addFlameCell(gx, gz, stateData, crownData, windData, sampleHeightWorld, count) {
    const i = gz * GRID_N + gx;
    const tG = stateData[i * 4];
    const tC = crownData[i * 4];
    const tMax = Math.max(tG, tC);
    if (tMax < 88) return count;

    const wx = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
    const wz = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
    const wy = sampleHeightWorld(wx, wz);

    const fx = Math.min(FLUID_N - 1, (gx * FLUID_N / GRID_N) | 0);
    const fz = Math.min(FLUID_N - 1, (gz * FLUID_N / GRID_N) | 0);
    const fi = (fz * FLUID_N + fx) * 4;
    const wvx = (windData[fi] / 127.5 - 1.0) * 0.65;
    const wvz = (windData[fi + 1] / 127.5 - 1.0) * 0.65;

    const intensity = (tMax - 80) / 175;
    const isCrown = tC > tG && tC > 105;
    flameTransform.position.set(wx, wy + (isCrown ? 3.2 : 0.1), wz);
    flameTransform.rotation.set(wvz * 0.55, (gx * 17 + gz * 31) % 6.28, -wvx * 0.55);
    flameTransform.scale.set(0.75 + intensity * 0.9, (isCrown ? 1.55 : 0.8) + intensity * 1.45, 0.75 + intensity * 0.9);
    flameTransform.updateMatrix();
    flameMesh.setMatrixAt(count, flameTransform.matrix);
    return count + 1;
  }

  function update({ stateData, crownData, windData, tileMaskData }, sampleHeightWorld, effectiveQuality) {
    let count = 0;
    const baseStride = effectiveQuality === 'low' ? 3 : 2;
    if (tileMaskData) {
      let activeTileCount = 0;
      for (let i = 0; i < tileMaskData.length; i++) {
        if (tileMaskData[i]) activeTileCount++;
      }
      if (activeTileCount === 0) {
        flameMesh.count = 0;
        flameMesh.instanceMatrix.needsUpdate = true;
        return;
      }
      const stride = activeTileCount > 70 ? baseStride + 2 : activeTileCount > 36 ? baseStride + 1 : baseStride;
      for (let tz = 0; tz < TILES_N && count < MAX_FLAMES; tz++) {
        for (let tx = 0; tx < TILES_N && count < MAX_FLAMES; tx++) {
          if (!tileMaskData[tz * TILES_N + tx]) continue;
          const gzMin = Math.max(2, tz * TILE_SIZE);
          const gzMax = Math.min(GRID_N - 2, gzMin + TILE_SIZE);
          const gxMin = Math.max(2, tx * TILE_SIZE);
          const gxMax = Math.min(GRID_N - 2, gxMin + TILE_SIZE);
          const startZ = gzMin + ((stride - (gzMin % stride)) % stride);
          const startX = gxMin + ((stride - (gxMin % stride)) % stride);
          for (let gz = startZ; gz < gzMax && count < MAX_FLAMES; gz += stride) {
            for (let gx = startX; gx < gxMax && count < MAX_FLAMES; gx += stride) {
              count = addFlameCell(gx, gz, stateData, crownData, windData, sampleHeightWorld, count);
            }
          }
        }
      }
    } else {
      for (let gz = 2; gz < GRID_N - 2 && count < MAX_FLAMES; gz += baseStride) {
        for (let gx = 2; gx < GRID_N - 2 && count < MAX_FLAMES; gx += baseStride) {
          count = addFlameCell(gx, gz, stateData, crownData, windData, sampleHeightWorld, count);
        }
      }
    }
    flameMesh.count = count;
    flameMesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh: flameMesh, update };
}
