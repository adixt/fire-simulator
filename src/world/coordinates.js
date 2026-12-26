import { CELL_SIZE, GRID_N, HALF_WORLD, WORLD_SIZE } from '../config.js';

export function sampleHeightWorld(worldData, wx, wz) {
  if (!worldData) return 0;
  const fx = ((wx + HALF_WORLD) / WORLD_SIZE) * (GRID_N - 1);
  const fz = ((wz + HALF_WORLD) / WORLD_SIZE) * (GRID_N - 1);
  const x0 = Math.max(0, Math.min(GRID_N - 2, fx | 0));
  const z0 = Math.max(0, Math.min(GRID_N - 2, fz | 0));
  const tx = fx - x0, tz = fz - z0;
  const h = worldData.heightMap;
  const h00 = h[z0 * GRID_N + x0];
  const h10 = h[z0 * GRID_N + x0 + 1];
  const h01 = h[(z0 + 1) * GRID_N + x0];
  const h11 = h[(z0 + 1) * GRID_N + x0 + 1];
  return (1 - tx) * ((1 - tz) * h00 + tz * h01) + tx * ((1 - tz) * h10 + tz * h11);
}

export function worldToGrid(wx, wz) {
  return {
    gx: Math.max(0, Math.min(GRID_N - 1, Math.floor(((wx + HALF_WORLD) / WORLD_SIZE) * GRID_N))),
    gz: Math.max(0, Math.min(GRID_N - 1, Math.floor(((wz + HALF_WORLD) / WORLD_SIZE) * GRID_N)))
  };
}

export function gridToWorld(gx, gz) {
  return { x: -HALF_WORLD + (gx + 0.5) * CELL_SIZE, z: -HALF_WORLD + (gz + 0.5) * CELL_SIZE };
}
