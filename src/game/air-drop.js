import { HALF_WORLD } from '../config.js';

const DROP_SPACING = 7;
const DEFAULT_HALF_LENGTH = 20;

export function isAirDropTool(tool) {
  return tool === 'water' || tool === 'retardant';
}

function distanceToEdge(point, dx, dz) {
  const maxX = dx === 0 ? Infinity : (Math.sign(dx) * HALF_WORLD - point.x) / dx;
  const maxZ = dz === 0 ? Infinity : (Math.sign(dz) * HALF_WORLD - point.z) / dz;
  return Math.max(0, Math.min(DEFAULT_HALF_LENGTH, maxX, maxZ));
}

export function createDropRoute(point, end) {
  if (!end || Math.hypot(end.x - point.x, end.z - point.z) < 1) {
    const angle = Math.atan2(point.x, point.z) + Math.PI * 0.5;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const before = distanceToEdge(point, -dx, -dz);
    const after = distanceToEdge(point, dx, dz);
    end = { x: point.x + dx * after, z: point.z + dz * after };
    point = { x: point.x - dx * before, z: point.z - dz * before };
  }

  const dx = end.x - point.x;
  const dz = end.z - point.z;
  const length = Math.hypot(dx, dz);
  return {
    start: { x: point.x, z: point.z },
    end: { x: end.x, z: end.z },
    length,
    dirX: length ? dx / length : 1,
    dirZ: length ? dz / length : 0,
    intervals: Math.max(1, Math.ceil(length / DROP_SPACING))
  };
}
