import { CELL_SIZE } from '../config.js';
import { RIVER, ROCK, ROAD, SCREE, WETLAND, TERRAIN_LABELS } from '../world/terrain-types.js';

export const GROUND_TOOLS = {
  firebreak: { name: 'Buldożer', color: 0xf5b938, speed: 9, heatLimit: 310, baseCost: 60 },
  truck: { name: 'Wóz gaśniczy', color: 0x55e6c1, speed: 12, heatLimit: 350, baseCost: 40 }
};
export const WORK_SPACING = 5;

export function isGroundTool(tool) {
  return Object.hasOwn(GROUND_TOOLS, tool);
}

export function canCross(tool, terrain) {
  return terrain !== RIVER && terrain !== ROCK && (terrain !== WETLAND || tool === 'firebreak');
}

export function groundSpeed(tool, { terrain, slope }) {
  const traction = terrain === SCREE ? 0.55 : terrain === WETLAND ? 0.32 : terrain === ROAD ? 1.15 : 1;
  return GROUND_TOOLS[tool].speed * traction / (1 + slope * 2.8);
}

export function sampleRoute(points, maxSpacing = CELL_SIZE * 0.5) {
  const path = [{ x: points[0].x, z: points[0].z }];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const from = path.at(-1);
    const to = points[i];
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.05) continue;
    const parts = Math.ceil(distance / maxSpacing);
    for (let part = 1; part <= parts; part++) {
      path.push({ x: from.x + dx * part / parts, z: from.z + dz * part / parts });
    }
    length += distance;
  }
  return { path, length };
}

export function planGroundRoute(tool, points, sampleGround, current) {
  const work = sampleRoute(points);
  const approach = current ? sampleRoute([current, work.path[0]]).path.slice(0, -1) : [];
  const path = [...approach, ...work.path];
  for (const point of path) {
    const { terrain } = sampleGround(point.x, point.z);
    if (!canCross(tool, terrain)) return { error: `Brak przejazdu przez teren „${TERRAIN_LABELS[terrain]}”.` };
  }
  return { path, workStart: approach.length, cost: GROUND_TOOLS[tool].baseCost + 8 * Math.ceil(work.length / WORK_SPACING) };
}
