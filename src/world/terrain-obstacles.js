import { CELL_SIZE, GRID_N, HALF_WORLD } from '../config.js';
import { makeNoise2D } from './random.js';
import { ROCK, SCREE, WETLAND } from './terrain-types.js';

export function riverProfile(z, canyon) {
  const center = canyon
    ? -115 + Math.sin(z * 0.02) * 14
    : 22 + Math.sin(z * 0.022) * 26 + Math.cos(z * 0.011) * 12;
  return { center, halfWidth: canyon ? 6.5 : 8.5 };
}

function isNearWater(riverMask, gx, gz, radius = 4) {
  const zMin = Math.max(0, gz - radius);
  const zMax = Math.min(GRID_N - 1, gz + radius);
  const xMin = Math.max(0, gx - radius);
  const xMax = Math.min(GRID_N - 1, gx + radius);
  for (let z = zMin; z <= zMax; z++) {
    const row = z * GRID_N;
    for (let x = xMin; x <= xMax; x++) {
      if (riverMask[row + x]) return true;
    }
  }
  return false;
}

export function createObstacleMask(mission, world) {
  const { heightMap, slopeX, slopeZ, riverMask, roadMask, fuelG, fuelU, fuelC } = world;
  const mask = new Uint8Array(heightMap.length);
  const terrainNoise = makeNoise2D(mission.seed + 1879);
  const customDem = Boolean(mission.customDem);
  const reservations = [
    ...mission.buildings.map(({ x, z }) => ({ x, z, radius: 11 })),
    ...mission.initialFires.map(({ x, z, r }) => ({ x, z, radius: r * CELL_SIZE + 4 }))
  ];

  for (let gz = 0; gz < GRID_N; gz++) {
    const z = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
    const river = customDem ? null : riverProfile(z, mission.canyon);
    for (let gx = 0; gx < GRID_N; gx++) {
      const i = gz * GRID_N + gx;
      if (riverMask[i] || roadMask[i] || world.bridgeMask?.[i]) continue;
      const x = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
      const patch = terrainNoise(x * 0.034 + 11, z * 0.030 - 5);
      const grade = Math.hypot(slopeX[i], slopeZ[i]);
      let type;
      if (customDem) {
        if (heightMap[i] < 8 && patch > -0.07 && isNearWater(riverMask, gx, gz, 4)) {
          type = WETLAND;
        } else if (heightMap[i] > 18 && patch > 0.30 && (grade > 0.22 || heightMap[i] > 32)) {
          type = ROCK;
        } else if (heightMap[i] > 14 && patch > 0.17 && grade > 0.25) {
          type = SCREE;
        }
      } else {
        const bankDistance = Math.abs(x - river.center) - river.halfWidth;
        if (bankDistance > 2.5 && bankDistance < 13 && heightMap[i] < 12 && patch > -0.07) {
          type = WETLAND;
        } else if (bankDistance > 14 && heightMap[i] > 15 && patch > 0.30 && (grade > 0.17 || heightMap[i] > 25)) {
          type = ROCK;
        } else if (bankDistance > 12 && heightMap[i] > 13 && patch > 0.17 && grade > 0.21) {
          type = SCREE;
        }
      }
      if (!type || reservations.some(site => (x - site.x) ** 2 + (z - site.z) ** 2 < site.radius ** 2)) continue;
      mask[i] = type;
      fuelG[i] = fuelU[i] = fuelC[i] = 0;
    }
  }
  return mask;
}
