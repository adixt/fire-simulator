import { CELL_SIZE, GRID_N } from '../config.js';
import { gridToWorld, worldToGrid } from '../world/coordinates.js';
import { RIVER, ROCK, ROAD, SCREE, WETLAND, TERRAIN_LABELS } from '../world/terrain-types.js';

export const GROUND_TOOLS = {
  firebreak: { name: 'Buldożer', color: 0xf5b938, speed: 9, heatLimit: 310, baseCost: 60 },
  truck: { name: 'Wóz gaśniczy', color: 0x55e6c1, speed: 12, heatLimit: 350, baseCost: 40 }
};
export const WORK_SPACING = 5;

const ASTAR_STEP = 2;
const COARSE_N = Math.floor(GRID_N / ASTAR_STEP);
const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, -1, Math.SQRT2]
];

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

export function validateWorkPath(tool, points, sampleGround) {
  if (!points?.length) return { ok: false, error: 'Brak wyznaczonej trasy.' };
  const { path } = sampleRoute(points);
  for (const point of path) {
    const { terrain } = sampleGround(point.x, point.z);
    if (!canCross(tool, terrain)) {
      return { ok: false, error: `Brak przejazdu przez teren „${TERRAIN_LABELS[terrain]}”.` };
    }
  }
  return { ok: true };
}

function pushHeap(heap, node) {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].f <= heap[i].f) break;
    const tmp = heap[parent];
    heap[parent] = heap[i];
    heap[i] = tmp;
    i = parent;
  }
}

function popHeap(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    const n = heap.length;
    while (true) {
      const left = i * 2 + 1;
      const right = left + 1;
      let smallest = i;
      if (left < n && heap[left].f < heap[smallest].f) smallest = left;
      if (right < n && heap[right].f < heap[smallest].f) smallest = right;
      if (smallest === i) break;
      const tmp = heap[i];
      heap[i] = heap[smallest];
      heap[smallest] = tmp;
      i = smallest;
    }
  }
  return top;
}

function simplifyPath(points) {
  if (points.length <= 2) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = out.at(-1);
    const b = points[i];
    const c = points[i + 1];
    const d1x = b.x - a.x, d1z = b.z - a.z;
    const d2x = c.x - b.x, d2z = c.z - b.z;
    const cross = Math.abs(d1x * d2z - d1z * d2x);
    if (cross > 1e-3) out.push(b);
  }
  out.push(points.at(-1));
  return out;
}

export function findGroundPath(tool, from, to, sampleGround, { avoidHeat = true, maxExpanded = 4500 } = {}) {
  const heatLimit = GROUND_TOOLS[tool].heatLimit;
  const softHeat = heatLimit * 0.6;
  const stepDist = CELL_SIZE * ASTAR_STEP;
  const maxSpeed = GROUND_TOOLS[tool].speed * 1.15;
  const total = COARSE_N * COARSE_N;
  const sampleCache = new Array(total);

  function toCoarse(point) {
    const { gx, gz } = worldToGrid(point.x, point.z);
    return {
      cx: Math.min(COARSE_N - 1, Math.max(0, Math.floor(gx / ASTAR_STEP))),
      cz: Math.min(COARSE_N - 1, Math.max(0, Math.floor(gz / ASTAR_STEP)))
    };
  }

  function coarseWorld(cx, cz) {
    return gridToWorld(cx * ASTAR_STEP + 0.5, cz * ASTAR_STEP + 0.5);
  }

  function getSample(cx, cz) {
    const idx = cz * COARSE_N + cx;
    if (!sampleCache[idx]) {
      const p = coarseWorld(cx, cz);
      sampleCache[idx] = sampleGround(p.x, p.z);
    }
    return sampleCache[idx];
  }

  function isPassable(cx, cz) {
    if (cx < 0 || cx >= COARSE_N || cz < 0 || cz >= COARSE_N) return false;
    const s = getSample(cx, cz);
    if (!canCross(tool, s.terrain)) return false;
    if (avoidHeat && s.heat >= heatLimit) return false;
    return true;
  }

  function nearestPassable(node) {
    if (isPassable(node.cx, node.cz)) return node;
    for (let r = 1; r <= 3; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (isPassable(node.cx + dx, node.cz + dz)) return { cx: node.cx + dx, cz: node.cz + dz };
        }
      }
    }
    return null;
  }

  const start = nearestPassable(toCoarse(from));
  const goal = nearestPassable(toCoarse(to));
  if (!start || !goal) return null;

  const startIdx = start.cz * COARSE_N + start.cx;
  const goalIdx = goal.cz * COARSE_N + goal.cx;
  if (startIdx === goalIdx) return [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];

  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);

  const h = (cx, cz) => (Math.hypot(goal.cx - cx, goal.cz - cz) * stepDist) / maxSpeed;
  const open = [];
  gScore[startIdx] = 0;
  pushHeap(open, { idx: startIdx, cx: start.cx, cz: start.cz, f: h(start.cx, start.cz) });

  let expanded = 0;
  while (open.length > 0 && expanded < maxExpanded) {
    const current = popHeap(open);
    if (closed[current.idx]) continue;
    if (current.idx === goalIdx) {
      const coarsePoints = [];
      let trace = goalIdx;
      while (trace !== -1) {
        const tx = trace % COARSE_N;
        const tz = (trace / COARSE_N) | 0;
        coarsePoints.push(coarseWorld(tx, tz));
        trace = cameFrom[trace];
      }
      coarsePoints.reverse();
      return simplifyPath([{ x: from.x, z: from.z }, ...coarsePoints, { x: to.x, z: to.z }]);
    }
    closed[current.idx] = 1;
    expanded++;

    for (const [dx, dz, mult] of DIRS) {
      const nx = current.cx + dx;
      const nz = current.cz + dz;
      if (!isPassable(nx, nz)) continue;
      if (dx !== 0 && dz !== 0 && (!isPassable(current.cx + dx, current.cz) || !isPassable(current.cx, current.cz + dz))) {
        continue;
      }
      const nIdx = nz * COARSE_N + nx;
      if (closed[nIdx]) continue;
      const s = getSample(nx, nz);
      const speed = Math.max(0.5, groundSpeed(tool, s));
      const heatPenalty = avoidHeat && s.heat >= softHeat ? 2.5 : 1.0;
      const tentative = gScore[current.idx] + (stepDist * mult * heatPenalty) / speed;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = current.idx;
        gScore[nIdx] = tentative;
        pushHeap(open, { idx: nIdx, cx: nx, cz: nz, f: tentative + h(nx, nz) });
      }
    }
  }
  return null;
}

function checkSegment(tool, path, sampleGround, checkHeat) {
  const heatLimit = GROUND_TOOLS[tool].heatLimit;
  for (const point of path) {
    const sample = sampleGround(point.x, point.z);
    if (!canCross(tool, sample.terrain)) return { ok: false, terrain: sample.terrain };
    if (checkHeat && sample.heat >= heatLimit) return { ok: false, hot: true };
  }
  return { ok: true };
}

export function planGroundRoute(tool, points, sampleGround, current, { usePathfinding = false } = {}) {
  const work = sampleRoute(points);
  for (const point of work.path) {
    const { terrain } = sampleGround(point.x, point.z);
    if (!canCross(tool, terrain)) return { error: `Brak przejazdu przez teren „${TERRAIN_LABELS[terrain]}”.` };
  }

  let approach = [];
  if (current) {
    const direct = sampleRoute([current, work.path[0]]).path.slice(0, -1);
    const check = checkSegment(tool, direct, sampleGround, usePathfinding);
    if (check.ok) {
      approach = direct;
    } else if (usePathfinding) {
      const routed = findGroundPath(tool, current, work.path[0], sampleGround);
      if (!routed) {
        return { error: 'Brak przejazdu do wyznaczonej trasy (sprawdź rzekę lub przeszkody).' };
      }
      approach = sampleRoute(routed).path.slice(0, -1);
    } else {
      return { error: `Brak przejazdu przez teren „${TERRAIN_LABELS[check.terrain]}”.` };
    }
  }

  const path = [...approach, ...work.path];
  return {
    path,
    workStart: approach.length,
    workLength: work.length,
    cost: GROUND_TOOLS[tool].baseCost + 8 * Math.ceil(work.length / WORK_SPACING)
  };
}
