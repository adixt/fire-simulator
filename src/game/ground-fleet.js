import { GRID_N } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { GROUND_TOOLS, WORK_SPACING, canCross, findGroundPath, groundSpeed, planGroundRoute, sampleRoute } from './ground-route.js';

const DEPLOY_DELAY = 0.45;
export const TRUCK_CANNON_RANGE = 20;
export const TRUCK_WATER_MAX = 100;
const CANNON_WATER_COST = 4;
const CANNON_COOLDOWN = 0.55;
const WORK_WATER_COST = 3.5;
const REFILL_RATE = 34;
const REFILL_PROXIMITY = 14;
const TANK_STANDOFF = 6;

export function findNearestWaterSource(wx, wz, riverBanks, buildings, sampleGround, maxHeat = 220) {
  let best = null;
  let shortest = Infinity;

  if (riverBanks) {
    for (const bank of riverBanks) {
      const dist2 = (bank.x - wx) ** 2 + (bank.z - wz) ** 2;
      if (dist2 >= shortest) continue;
      if (sampleGround(bank.x, bank.z).heat >= maxHeat) continue;
      shortest = dist2;
      best = bank;
    }
  }

  if (buildings) {
    for (const building of buildings) {
      if (building.type !== 'tank' || building.destroyed) continue;
      const dx = wx - building.x;
      const dz = wz - building.z;
      const dist = Math.hypot(dx, dz);
      const standX = dist > 0.1 ? building.x + (dx / dist) * TANK_STANDOFF : building.x + TANK_STANDOFF;
      const standZ = dist > 0.1 ? building.z + (dz / dist) * TANK_STANDOFF : building.z;
      const standSample = sampleGround(standX, standZ);
      let candidate = null;
      if (canCross('truck', standSample.terrain) && standSample.heat < maxHeat) {
        candidate = { x: standX, z: standZ };
      } else {
        const centerSample = sampleGround(building.x, building.z);
        if (canCross('truck', centerSample.terrain) && centerSample.heat < maxHeat) {
          candidate = { x: building.x, z: building.z };
        }
      }
      if (!candidate) continue;
      const dist2 = (candidate.x - wx) ** 2 + (candidate.z - wz) ** 2;
      if (dist2 < shortest) {
        shortest = dist2;
        best = candidate;
      }
    }
  }

  return best;
}

export function createGroundFleet({
  sampleGround, queueAction, onWork,
  findFireTarget = null, findWaterPoint = null, onCannonFire = null
}) {
  const units = new Map();
  let config = {
    limits: { firebreak: 1, truck: 1 },
    enablePathfinding: false,
    enableTruckCannon: false,
    enableWaterTank: false
  };

  function configure({
    limits = { firebreak: 1, truck: 1 },
    enablePathfinding = false,
    enableTruckCannon = false,
    enableWaterTank = false
  } = {}) {
    config = {
      limits: { firebreak: limits.firebreak ?? 1, truck: limits.truck ?? 1 },
      enablePathfinding: Boolean(enablePathfinding),
      enableTruckCannon: Boolean(enableTruckCannon),
      enableWaterTank: Boolean(enableWaterTank)
    };
  }

  function unitLabel(tool, id) {
    const base = GROUND_TOOLS[tool].name;
    const match = id.match(/-(\d+)$/);
    return match ? `${base} #${match[1]}` : base;
  }

  function unitsOfTool(tool) {
    const result = [];
    for (const unit of units.values()) {
      if (unit.tool === tool) result.push(unit);
    }
    return result;
  }

  function nextFreeId(tool) {
    const limit = config.limits[tool] ?? 1;
    if (limit === 1) return tool;
    for (let i = 1; i <= limit; i++) {
      const id = `${tool}-${i}`;
      if (!units.has(id)) return id;
    }
    return null;
  }

  function isHot(tool, point) {
    return sampleGround(point.x, point.z).heat >= GROUND_TOOLS[tool].heatLimit;
  }

  function prepare(tool, points, { preferredUnitId } = {}) {
    const limit = config.limits[tool] ?? 1;
    const routeOpts = { usePathfinding: config.enablePathfinding };
    let chosenPlan = null;
    let chosenId = null;

    if (preferredUnitId && units.has(preferredUnitId)) {
      const preferred = units.get(preferredUnitId);
      if (preferred.tool === tool) {
        const plan = planGroundRoute(tool, points, sampleGround, preferred, routeOpts);
        if (plan.error) return plan;
        chosenPlan = plan;
        chosenId = preferred.id;
      }
    }

    if (!chosenPlan) {
      let bestApproach = Infinity;
      let lastIdleError = null;
      for (const unit of unitsOfTool(tool)) {
        if (unit.status !== 'idle') continue;
        if (tool === 'truck' && config.enableWaterTank && unit.water < 15) continue;
        const plan = planGroundRoute(tool, points, sampleGround, unit, routeOpts);
        if (plan.error) {
          lastIdleError = plan.error;
          continue;
        }
        if (plan.workStart < bestApproach) {
          bestApproach = plan.workStart;
          chosenPlan = plan;
          chosenId = unit.id;
        }
      }

      if (!chosenPlan) {
        const freeId = nextFreeId(tool);
        if (freeId) {
          const plan = planGroundRoute(tool, points, sampleGround, null, routeOpts);
          if (plan.error) return plan;
          if (isHot(tool, plan.path[0])) return { error: 'Początek trasy znajduje się w ogniu.' };
          chosenPlan = plan;
          chosenId = freeId;
        } else if (lastIdleError) {
          return { error: lastIdleError };
        } else if (limit === 1) {
          return { error: 'Jednostka wykonuje poprzednie zadanie.' };
        } else {
          return { error: `Wszystkie jednostki (${GROUND_TOOLS[tool].name}) są zajęte. Odwołaj lub poczekaj.` };
        }
      }
    }

    return {
      ...chosenPlan,
      unitId: chosenId,
      label: unitLabel(tool, chosenId),
      isClickDefend: tool === 'truck' && config.enableTruckCannon && chosenPlan.workLength < 4
    };
  }

  function dispatch(tool, plan) {
    const id = plan.unitId ?? nextFreeId(tool) ?? (config.limits[tool] === 1 ? tool : `${tool}-1`);
    const existing = units.get(id);
    const unit = existing ?? {
      id,
      label: unitLabel(tool, id),
      x: plan.path[0].x,
      z: plan.path[0].z,
      tool,
      heading: 0,
      water: TRUCK_WATER_MAX,
      maxWater: TRUCK_WATER_MAX,
      cannonCooldown: 0,
      sprayTarget: null,
      defendPoint: null,
      resumeOrder: null
    };
    Object.assign(unit, {
      id,
      label: unitLabel(tool, id),
      status: plan.workStart ? 'moving' : 'working',
      path: plan.path,
      workStart: plan.workStart,
      next: plan.workStart ? 1 : 0,
      delay: DEPLOY_DELAY,
      sinceWork: 0,
      lastWorked: null,
      previous: null,
      defendPoint: plan.isClickDefend ? { ...plan.path.at(-1) } : null,
      resumeOrder: null
    });
    units.set(id, unit);
    return unit;
  }

  function workAt(unit) {
    const { gx, gz } = worldToGrid(unit.x, unit.z);
    const cell = gz * GRID_N + gx;
    if (cell === unit.lastWorked) return;
    if (unit.tool === 'truck' && config.enableWaterTank && unit.water < WORK_WATER_COST) return;
    unit.lastWorked = cell;
    unit.sinceWork = 0;
    const firebreak = unit.tool === 'firebreak';
    if (!firebreak && config.enableWaterTank) {
      unit.water = Math.max(0, unit.water - WORK_WATER_COST);
    }
    queueAction({
      action: firebreak ? 'firebreak' : 'water',
      source: 'ground',
      gx, gz,
      radius: 5,
      strength: firebreak ? 1 : 0.85
    });
    onWork(unit);
  }

  function startRefill(unit) {
    if (!findWaterPoint) return false;
    const bank = findWaterPoint(unit.x, unit.z);
    if (!bank) return false;
    const dist = Math.hypot(bank.x - unit.x, bank.z - unit.z);
    if (dist <= REFILL_PROXIMITY) {
      unit.resumeOrder = unit.path && unit.next < unit.path.length
        ? { path: unit.path, workStart: unit.workStart, next: unit.next, defendPoint: unit.defendPoint }
        : unit.defendPoint ? { defendPoint: unit.defendPoint } : null;
      unit.status = 'refilling';
      unit.path = null;
      unit.next = 0;
      return true;
    }
    const routed = findGroundPath('truck', unit, bank, sampleGround, { avoidHeat: true });
    if (!routed) return false;
    const refillPath = sampleRoute(routed).path;
    unit.resumeOrder = unit.path && unit.next < unit.path.length
      ? { path: unit.path, workStart: unit.workStart, next: unit.next, defendPoint: unit.defendPoint }
      : unit.defendPoint ? { defendPoint: unit.defendPoint } : null;
    unit.status = 'refilling';
    unit.path = refillPath;
    unit.workStart = refillPath.length;
    unit.next = 1;
    unit.delay = 0;
    return true;
  }

  function finishRefill(unit) {
    const resume = unit.resumeOrder;
    unit.resumeOrder = null;
    if (!resume) {
      unit.status = 'idle';
      unit.path = null;
      unit.next = 0;
      return;
    }
    if (resume.path && resume.next < resume.path.length) {
      const target = resume.path[resume.next];
      const back = config.enablePathfinding
        ? findGroundPath('truck', unit, target, sampleGround, { avoidHeat: true })
        : null;
      const approach = back ? sampleRoute(back).path : sampleRoute([unit, target]).path;
      const tail = resume.path.slice(resume.next);
      unit.path = [...approach.slice(0, -1), ...tail];
      unit.workStart = Math.max(0, approach.length - 1 + Math.max(0, resume.workStart - resume.next));
      unit.next = 1;
      unit.defendPoint = resume.defendPoint ?? null;
      unit.status = 'moving';
    } else if (resume.defendPoint) {
      const back = config.enablePathfinding
        ? findGroundPath('truck', unit, resume.defendPoint, sampleGround, { avoidHeat: true })
        : null;
      const approach = back ? sampleRoute(back).path : sampleRoute([unit, resume.defendPoint]).path;
      unit.path = approach;
      unit.workStart = approach.length;
      unit.next = 1;
      unit.defendPoint = resume.defendPoint;
      unit.status = 'moving';
    } else {
      unit.status = 'idle';
    }
  }

  function stepTruckSystems(unit, dt) {
    if (unit.sprayTarget) {
      unit.sprayTarget.timer -= dt;
      if (unit.sprayTarget.timer <= 0) unit.sprayTarget = null;
    }

    if (config.enableWaterTank) {
      const bank = findWaterPoint ? findWaterPoint(unit.x, unit.z) : null;
      const nearWater = Boolean(bank && Math.hypot(bank.x - unit.x, bank.z - unit.z) <= REFILL_PROXIMITY);
      if (nearWater && unit.water < TRUCK_WATER_MAX) {
        unit.water = Math.min(TRUCK_WATER_MAX, unit.water + REFILL_RATE * dt);
        if (unit.status === 'refilling' && unit.water >= TRUCK_WATER_MAX) {
          finishRefill(unit);
          return;
        }
      } else if (unit.status === 'refilling' && (!unit.path || unit.next >= unit.path.length)) {
        unit.water = Math.min(TRUCK_WATER_MAX, unit.water + REFILL_RATE * dt);
        if (unit.water >= TRUCK_WATER_MAX) {
          finishRefill(unit);
          return;
        }
      }
      if (unit.water < Math.min(CANNON_WATER_COST, WORK_WATER_COST) && unit.status !== 'refilling') {
        startRefill(unit);
      }
    }

    if (config.enableTruckCannon && unit.status !== 'refilling' && findFireTarget) {
      unit.cannonCooldown = Math.max(0, unit.cannonCooldown - dt);
      if (unit.cannonCooldown <= 0 && (!config.enableWaterTank || unit.water >= CANNON_WATER_COST)) {
        const target = findFireTarget(unit.x, unit.z, TRUCK_CANNON_RANGE);
        if (target) {
          queueAction({
            action: 'water',
            source: 'ground',
            gx: target.gx,
            gz: target.gz,
            radius: 5,
            strength: 0.95
          });
          if (config.enableWaterTank) unit.water = Math.max(0, unit.water - CANNON_WATER_COST);
          unit.sprayTarget = { x: target.x, z: target.z, timer: 0.6 };
          unit.cannonCooldown = CANNON_COOLDOWN;
          onCannonFire?.(unit, target);
        }
      }
    }
  }

  function updateUnit(unit, dt) {
    if (unit.tool === 'truck') stepTruckSystems(unit, dt);
    if (unit.status === 'idle' || unit.status === 'defending') return;
    if (unit.status === 'refilling' && (!unit.path || unit.next >= unit.path.length)) return;
    if (!unit.path) return;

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

      if (unit.status !== 'refilling') {
        unit.status = unit.next >= unit.workStart ? 'working' : 'moving';
      }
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
      if (unit.status !== 'refilling' && unit.next > unit.workStart) unit.sinceWork += travel;
      dt -= travel / speed;

      if (travel < distance) break;
      unit.x = target.x;
      unit.z = target.z;
      if (unit.status !== 'refilling' && (unit.next === unit.workStart || (unit.next > unit.workStart
        && (unit.sinceWork >= WORK_SPACING || unit.next === unit.path.length - 1)))) {
        workAt(unit);
      }
      if (unit.next > 0) unit.previous = unit.path[unit.next - 1];
      unit.next++;
    }
    if (unit.next >= unit.path.length) {
      if (unit.status === 'refilling') {
        if (unit.water >= TRUCK_WATER_MAX) finishRefill(unit);
      } else if (unit.defendPoint) {
        unit.status = 'defending';
      } else {
        unit.status = 'idle';
      }
    }
  }

  function cancelUnit(unitId) {
    const unit = units.get(unitId);
    if (!unit) return false;
    unit.status = 'idle';
    unit.path = null;
    unit.next = 0;
    unit.defendPoint = null;
    unit.resumeOrder = null;
    unit.sprayTarget = null;
    return true;
  }

  function recallUnit(unitId) {
    return units.delete(unitId);
  }

  function getSummary() {
    const summary = {};
    for (const tool of ['firebreak', 'truck']) {
      const list = unitsOfTool(tool);
      const total = config.limits[tool] ?? 1;
      const idle = list.filter(u => u.status === 'idle').length;
      const busy = list.length - idle;
      summary[tool] = { total, deployed: list.length, idle, busy, units: list };
    }
    return summary;
  }

  return {
    configure, prepare, dispatch, cancelUnit, recallUnit, getSummary, units,
    update(dt) { for (const unit of units.values()) updateUnit(unit, dt); },
    clear() { units.clear(); }
  };
}
