import { GRID_N, HALF_WORLD, WORLD_SIZE, CELL_SIZE } from '../config.js';
import { makeNoise2D, mulberry32 } from './random.js';
import { applyGroundFeatures } from './ground-features.js';
import { createObstacleMask, riverProfile } from './terrain-obstacles.js';

export function generateWorldData(mission) {
  const noise = makeNoise2D(mission.seed);
  const noise2 = makeNoise2D(mission.seed + 509);
  const rand = mulberry32(mission.seed + 99);

  const heightMap = new Float32Array(GRID_N * GRID_N);
  const slopeX = new Float32Array(GRID_N * GRID_N);
  const slopeZ = new Float32Array(GRID_N * GRID_N);
  const riverMask = new Uint8Array(GRID_N * GRID_N);
  const speciesMap = new Uint8Array(GRID_N * GRID_N);
  const fuelG = new Float32Array(GRID_N * GRID_N);
  const fuelU = new Float32Array(GRID_N * GRID_N);
  const fuelC = new Float32Array(GRID_N * GRID_N);

  if (mission.customDem) {
    heightMap.set(mission.customDem.heightMap);
    riverMask.set(mission.customDem.waterMask);
    for (let gz = 0; gz < GRID_N; gz++) {
      const wz = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
      for (let gx = 0; gx < GRID_N; gx++) {
        const wx = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
        const i = gz * GRID_N + gx;
        if (riverMask[i]) {
          speciesMap[i] = 1;
          fuelG[i] = 0; fuelU[i] = 0; fuelC[i] = 0;
          continue;
        }
        const h = heightMap[i];
        const bio = noise2(wx * 0.018, wz * 0.018);
        if (bio > 0.28 && h > 16) {
          speciesMap[i] = 2;
          fuelG[i] = 0.95; fuelU[i] = 0.9; fuelC[i] = 0.92;
        } else if (bio < -0.14 || h < 8) {
          speciesMap[i] = 1;
          fuelG[i] = 0.72; fuelU[i] = 0.78; fuelC[i] = 0.85;
        } else {
          speciesMap[i] = 0;
          fuelG[i] = 0.88; fuelU[i] = 0.86; fuelC[i] = 0.95;
        }
        const jitter = 0.82 + rand() * 0.34;
        fuelG[i] = Math.min(1, fuelG[i] * jitter);
        fuelU[i] = Math.min(1, fuelU[i] * jitter);
        fuelC[i] = Math.min(1, fuelC[i] * jitter);
      }
    }
  } else {
    for (let gz = 0; gz < GRID_N; gz++) {
      const wz = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
      const { center: riverCenterX, halfWidth: riverHalfW } = riverProfile(wz, mission.canyon);

      for (let gx = 0; gx < GRID_N; gx++) {
        const wx = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
        const i = gz * GRID_N + gx;

        let h = 0, amp = 18, freq = 0.0075;
        for (let o = 0; o < 4; o++) {
          const n = noise(wx * freq + 12, wz * freq - 8);
          h += (1.0 - Math.abs(n)) * amp;
          amp *= 0.48;
          freq *= 2.08;
        }

        if (mission.canyon) {
          const ramp = ((wx + HALF_WORLD) / WORLD_SIZE) * 34;
          const gorge = Math.abs(wz) * 0.12;
          h = h * 0.55 + ramp + gorge;
        } else {
          h += 4;
        }

        const distRiver = Math.abs(wx - riverCenterX);
        if (distRiver < riverHalfW + 14) {
          const t = Math.max(0, Math.min(1, (distRiver - riverHalfW) / 14));
          const smooth = t * t * (3 - 2 * t);
          h = h * smooth + 1.2 * (1 - smooth);
        }
        if (distRiver < riverHalfW) {
          riverMask[i] = 1;
          h = 0.8;
        }

        heightMap[i] = h;

        const bio = noise2(wx * 0.018, wz * 0.018);
        if (bio > 0.28 && h > 16) {
          speciesMap[i] = 2;
          fuelG[i] = 0.95; fuelU[i] = 0.9; fuelC[i] = 0.92;
        } else if (bio < -0.14 || distRiver < riverHalfW + 18) {
          speciesMap[i] = 1;
          fuelG[i] = 0.72; fuelU[i] = 0.78; fuelC[i] = 0.85;
        } else {
          speciesMap[i] = 0;
          fuelG[i] = 0.88; fuelU[i] = 0.86; fuelC[i] = 0.95;
        }

        const jitter = 0.82 + rand() * 0.34;
        fuelG[i] = Math.min(1, fuelG[i] * jitter);
        fuelU[i] = Math.min(1, fuelU[i] * jitter);
        fuelC[i] = Math.min(1, fuelC[i] * jitter);
      }
    }
  }

  const roadMask = applyGroundFeatures(mission, { heightMap, riverMask, fuelG, fuelU, fuelC });

  for (let gz = 1; gz < GRID_N - 1; gz++) {
    for (let gx = 1; gx < GRID_N - 1; gx++) {
      const i = gz * GRID_N + gx;
      slopeX[i] = (heightMap[i + 1] - heightMap[i - 1]) / (2 * CELL_SIZE);
      slopeZ[i] = (heightMap[i + GRID_N] - heightMap[i - GRID_N]) / (2 * CELL_SIZE);
    }
  }

  const world = { heightMap, slopeX, slopeZ, riverMask, roadMask, speciesMap, fuelG, fuelU, fuelC };
  return { ...world, terrainMask: createObstacleMask(mission, world) };
}
