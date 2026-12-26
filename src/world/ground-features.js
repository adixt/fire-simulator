import { CELL_SIZE, GRID_N, HALF_WORLD } from '../config.js';
import { sampleHeightWorld } from './coordinates.js';

const PAD_RADIUS = 7.5;
const CLEARING_RADIUS = 14;
const ROAD_HALF_WIDTH = 3.2;

function roadCenters(z, canyon) {
  const west = (canyon ? -37 : -66) + 10 * Math.sin(z * 0.035) + 6 * Math.cos(z * 0.061);
  const east = (canyon ? 103 : 108) + 9 * Math.sin(z * 0.039 + 0.75) + 7 * Math.cos(z * 0.025);
  return [west, east];
}

function getSettlement(buildings, heightMap) {
  if (!buildings.length) return null;
  const center = { x: 0, z: 0, height: 0 };
  for (const building of buildings) {
    center.x += building.x;
    center.z += building.z;
    center.height += sampleHeightWorld({ heightMap }, building.x, building.z);
  }
  center.x /= buildings.length;
  center.z /= buildings.length;
  center.height /= buildings.length;
  return center;
}

export function applyGroundFeatures(mission, land) {
  const { heightMap, riverMask, fuelG, fuelU, fuelC } = land;
  const roadMask = new Uint8Array(heightMap.length);
  const site = getSettlement(mission.buildings, heightMap);
  const roadAccess = site && roadCenters(site.z, mission.canyon)
    .reduce((near, x) => Math.abs(x - site.x) < Math.abs(near - site.x) ? x : near);

  for (let gz = 0; gz < GRID_N; gz++) {
    const z = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
    const [west, east] = roadCenters(z, mission.canyon);
    for (let gx = 0; gx < GRID_N; gx++) {
      const i = gz * GRID_N + gx;
      if (riverMask[i]) continue;
      const x = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
      if (site) {
        let distance = CLEARING_RADIUS;
        for (const building of mission.buildings) {
          distance = Math.min(distance, Math.hypot(x - building.x, z - building.z));
        }
        const edge = Math.max(0, (distance - PAD_RADIUS) / (CLEARING_RADIUS - PAD_RADIUS));
        const blend = edge * edge * (3 - 2 * edge);
        heightMap[i] = site.height + (heightMap[i] - site.height) * blend;
      }

      const onMainRoad = Math.min(Math.abs(x - west), Math.abs(x - east)) <= ROAD_HALF_WIDTH;
      const onAccessRoad = site && Math.abs(z - site.z) <= ROAD_HALF_WIDTH
        && x >= Math.min(site.x, roadAccess) && x <= Math.max(site.x, roadAccess);
      if (onMainRoad || onAccessRoad) {
        roadMask[i] = 1;
        fuelG[i] = 0;
        fuelU[i] = 0;
        fuelC[i] = 0;
      }
    }
  }
  return roadMask;
}
