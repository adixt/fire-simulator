import { GRID_N, HALF_WORLD, WORLD_SIZE, CELL_SIZE } from '../config.js';
import { assignCellBiome } from './biomes.js';
import { applyGroundFeatures } from './ground-features.js';
import { makeNoise2D, mulberry32 } from './random.js';
import { createObstacleMask, riverProfile } from './terrain-obstacles.js';

function computeProceduralHeight(noise, mission, wx, wz, riverCenterX, riverHalfW) {
  let h = 0;
  let amp = 18;
  let freq = 0.0075;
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
  const inRiver = distRiver < riverHalfW;
  return { height: inRiver ? 0.8 : h, inRiver, nearWater: distRiver < riverHalfW + 18 };
}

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
  const biomes = { speciesMap, fuelG, fuelU, fuelC };
  const customDem = Boolean(mission.customDem);

  if (customDem) {
    heightMap.set(mission.customDem.heightMap);
    riverMask.set(mission.customDem.waterMask);
  }

  for (let gz = 0; gz < GRID_N; gz++) {
    const wz = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
    const river = customDem ? null : riverProfile(wz, mission.canyon);

    for (let gx = 0; gx < GRID_N; gx++) {
      const wx = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
      const i = gz * GRID_N + gx;

      let nearWater;
      if (customDem) {
        if (riverMask[i]) {
          speciesMap[i] = 1;
          continue;
        }
        nearWater = heightMap[i] < 8;
      } else {
        const terrain = computeProceduralHeight(noise, mission, wx, wz, river.center, river.halfWidth);
        heightMap[i] = terrain.height;
        if (terrain.inRiver) riverMask[i] = 1;
        nearWater = terrain.nearWater;
      }

      assignCellBiome(biomes, i, { bio: noise2(wx * 0.018, wz * 0.018), height: heightMap[i], nearWater, rand });
    }
  }

  const { roadMask, bridgeMask, bridges } = applyGroundFeatures(mission, { heightMap, riverMask, fuelG, fuelU, fuelC });

  for (let gz = 1; gz < GRID_N - 1; gz++) {
    for (let gx = 1; gx < GRID_N - 1; gx++) {
      const i = gz * GRID_N + gx;
      slopeX[i] = (heightMap[i + 1] - heightMap[i - 1]) / (2 * CELL_SIZE);
      slopeZ[i] = (heightMap[i + GRID_N] - heightMap[i - GRID_N]) / (2 * CELL_SIZE);
    }
  }

  const world = { heightMap, slopeX, slopeZ, riverMask, roadMask, bridgeMask, bridges, speciesMap, fuelG, fuelU, fuelC };
  return { ...world, terrainMask: createObstacleMask(mission, world) };
}
