import { GRID_N } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { GROUND_TOOLS, WORK_SPACING, groundSpeed, planGroundRoute } from './ground-route.js';

const DEPLOY_DELAY = 0.45;

export function createGroundFleet({ sampleGround, queueAction, onWork }) {
  const units = new Map();

  function prepare(tool, points) {
    const unit = units.get(tool);
    if (unit && (unit.status === 'moving' || unit.status === 'working')) {
      return { error: 'Jednostka wykonuje poprzednie zadanie.' };
    }
    const plan = planGroundRoute(tool, points, sampleGround, unit);
    if (plan.error) return plan;
    const start = plan.path[0];
    if (!unit && isHot(tool, start)) return { error: 'Początek trasy znajduje się w ogniu.' };
    return plan;
  }

  function dispatch(tool, plan) {
    const unit = units.get(tool) ?? { ...plan.path[0], tool, heading: 0 };
    Object.assign(unit, {
      status: plan.workStart ? 'moving' : 'working',
      path: plan.path, workStart: plan.workStart, next: plan.workStart ? 1 : 0, delay: DEPLOY_DELAY,
      sinceWork: 0, lastWorked: null, previous: null
    });
    units.set(tool, unit);
  }

  function isHot(tool, point) {
    return sampleGround(point.x, point.z).heat >= GROUND_TOOLS[tool].heatLimit;
  }

  function workAt(unit) {
    const { gx, gz } = worldToGrid(unit.x, unit.z);
    const cell = gz * GRID_N + gx;
    if (cell === unit.lastWorked) return;
    unit.lastWorked = cell;
    unit.sinceWork = 0;
    const firebreak = unit.tool === 'firebreak';
    queueAction({
      action: firebreak ? 'firebreak' : 'water', source: 'ground',
      gx, gz, radius: firebreak ? 4 : 5, strength: firebreak ? 1 : 0.85
    });
    onWork(unit);
  }

  function updateUnit(unit, dt) {
    if (unit.status === 'idle') return;
    if (unit.delay > 0) {
      const delay = Math.min(dt, unit.delay);
      unit.delay -= delay;
      dt -= delay;
    }
    while (dt > 0 && unit.next < unit.path.length) {
      const target = unit.path[unit.next];
      if (isHot(unit.tool, target)) {
        unit.status = isHot(unit.tool, unit) || (unit.previous && isHot(unit.tool, unit.previous))
          ? 'cut-off' : 'blocked';
        return;
      }

      unit.status = unit.next >= unit.workStart ? 'working' : 'moving';
      const dx = target.x - unit.x;
      const dz = target.z - unit.z;
      const distance = Math.hypot(dx, dz);
      const speed = groundSpeed(unit.tool, sampleGround(target.x, target.z));
      const travel = Math.min(distance, speed * dt);
      if (distance > 0.001) {
        unit.heading = Math.atan2(dx, dz);
        unit.x += dx / distance * travel;
        unit.z += dz / distance * travel;
      }
      if (unit.next > unit.workStart) unit.sinceWork += travel;
      dt -= travel / speed;

      if (travel < distance) break;
      unit.x = target.x;
      unit.z = target.z;
      if (unit.next === unit.workStart || (unit.next > unit.workStart
        && (unit.sinceWork >= WORK_SPACING || unit.next === unit.path.length - 1))) {
        workAt(unit);
      }
      if (unit.next > 0) unit.previous = unit.path[unit.next - 1];
      unit.next++;
    }
    if (unit.next === unit.path.length) unit.status = 'idle';
  }

  return {
    prepare, dispatch, units,
    update(dt) { for (const unit of units.values()) updateUnit(unit, dt); },
    clear() { units.clear(); }
  };
}
