import { CELL_SIZE, GRID_N } from '../config.js';
import { gridToWorld, worldToGrid } from './coordinates.js';

const LANE_ROWS = 48;
const HULL_MARGIN = 1.8;

export function findRiverLanes({ riverMask, bridgeMask }) {
  const centres = [];
  for (let gz = 0; gz < GRID_N; gz++) {
    let first = -1;
    let last = -1;
    for (let gx = 0; gx < GRID_N; gx++) {
      if (!riverMask[gz * GRID_N + gx]) continue;
      if (first < 0) first = gx;
      last = gx;
    }
    if (first >= 0) centres[gz] = gridToWorld((first + last) / 2, gz);
  }

  const lanes = [];
  for (let row = 4; row + LANE_ROWS < GRID_N - 4; row += 12) {
    const entry = centres[row];
    const exit = centres[row + LANE_ROWS];
    if (!entry || !exit || !isWaterCorridor(riverMask, bridgeMask, entry, exit)) continue;
    lanes.push({ entry, exit });
  }
  return lanes;
}

function isWaterCorridor(mask, bridgeMask, entry, exit) {
  const dx = exit.x - entry.x;
  const dz = exit.z - entry.z;
  const checks = Math.ceil(Math.hypot(dx, dz) / (CELL_SIZE * 0.5));
  for (let i = 0; i <= checks; i++) {
    const fraction = i / checks;
    const x = entry.x + dx * fraction;
    const z = entry.z + dz * fraction;
    for (const margin of [-HULL_MARGIN, 0, HULL_MARGIN]) {
      const { gx, gz } = worldToGrid(x + margin, z);
      if (!mask[gz * GRID_N + gx]) return false;
      if (bridgeMask) {
        for (let bz = Math.max(0, gz - 3); bz <= Math.min(GRID_N - 1, gz + 3); bz++) {
          if (bridgeMask[bz * GRID_N + gx]) return false;
        }
      }
    }
  }
  return true;
}

export function nearestRiverLane(lanes, point) {
  let best;
  let shortest = Infinity;
  for (const lane of lanes) {
    const startDistance = (lane.entry.x - point.x) ** 2 + (lane.entry.z - point.z) ** 2;
    const endDistance = (lane.exit.x - point.x) ** 2 + (lane.exit.z - point.z) ** 2;
    if (Math.min(startDistance, endDistance) >= shortest) continue;
    shortest = Math.min(startDistance, endDistance);
    best = startDistance <= endDistance ? lane : { entry: lane.exit, exit: lane.entry };
  }
  return best;
}
