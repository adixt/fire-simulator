import { GRID_N } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { GROUND_TOOLS, WORK_SPACING, canCross, findGroundPath, groundSpeed, planGroundRoute, sampleRoute } from './ground-route.js';

const DEPLOY_DELAY = 0.45;
export const TRUCK_CANNON_RANGE = 20;
export const TRUCK_WATER_MAX = 100;
const CANNON_WATER_COST = 4;
const CANNON_COOLDOWN = 0.58;
const WORK_WATER_COST = 3.5;
const REFILL_RATE = 34;
const REFILL_PROXIMITY = 14;
const TANK_STANDOFF = 6;
const REFILL_RETRY_SECONDS = 3.0;
const REROUTE_RETRY_SECONDS = 2.0;
const MAX_QUEUED_ORDERS = 4;
const PREWET_WATER_COST = 2.5;
const PREWET_COOLDOWN = 1.6;
const PREWET_WATER_RESERVE = 20;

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
  findFireTarget = null, findDryTarget = null, findWaterPoint = null, onCannonFire = null, onAlert = null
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

  function prepare(tool, points, options = {}) {
    const { preferredUnitId = null, append = false } = options;
    const limit = config.limits[tool] ?? 1;
    const routeOpts = { usePathfinding: config.enablePathfinding };
    let chosenPlan = null;
    let chosenId = null;

    if (append && preferredUnitId && units.has(preferredUnitId)) {
      const targetUnit = units.get(preferredUnitId);
      if (targetUnit.tool === tool && targetUnit.status !== 'idle') {
        if ((targetUnit.queuedOrders?.length ?? 0) >= MAX_QUEUED_ORDERS) {
          return { error: `Kolejka rozkazów jednostki jest pełna (maks. ${MAX_QUEUED_ORDERS}).` };
        }
        const lastQueued = targetUnit.queuedOrders?.at(-1)?.path;
        const anchor = lastQueued?.length
          ? lastQueued.at(-1)
          : targetUnit.path?.length
            ? targetUnit.path.at(-1)
            : { x: targetUnit.x, z: targetUnit.z };
        const plan = planGroundRoute(tool, points, sampleGround, anchor, routeOpts);
        if (plan.error) return plan;
        return {
          ...plan,
          unitId: targetUnit.id,
          label: targetUnit.label,
          append: true,
          isClickDefend: tool === 'truck' && config.enableTruckCannon && plan.workLength < 4
        };
      }
    }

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
    if (plan.append && existing && existing.status !== 'idle') {
      existing.queuedOrders ??= [];
      existing.queuedOrders.push({
        path: plan.path,
        workStart: plan.workStart,
        defendPoint: plan.isClickDefend ? { ...plan.path.at(-1) } : null
      });
      return existing;
    }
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
      prewet: false,
      prewetCooldown: 0,
      queuedOrders: [],
      sprayTarget: null,
      defendPoint: null,
      resumeOrder: null,
      refillRetryTimer: 0,
      rerouteTimer: 0,
      preHazardStatus: null,
      retreating: false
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
      queuedOrders: [],
      defendPoint: plan.isClickDefend ? { ...plan.path.at(-1) } : null,
      resumeOrder: null,
      refillRetryTimer: 0,
      rerouteTimer: 0,
      preHazardStatus: null,
      retreating: false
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

  function startNextQueuedOrder(unit) {
    const nextOrder = unit.queuedOrders?.shift();
    if (!nextOrder || !nextOrder.path?.length) return false;
    let path = nextOrder.path;
    let workStart = nextOrder.workStart ?? 0;
    const first = path[0];
    if (Math.hypot(first.x - unit.x, first.z - unit.z) > 6) {
      const routed = config.enablePathfinding
        ? findGroundPath(unit.tool, unit, first, sampleGround, { avoidHeat: true })
        : null;
      const approach = routed ? sampleRoute(routed).path : sampleRoute([unit, first]).path;
      path = [...approach.slice(0, -1), ...path];
      workStart = Math.max(0, approach.length - 1 + workStart);
    }
    unit.path = path;
    unit.workStart = workStart;
    unit.next = workStart ? 1 : 0;
    unit.status = workStart ? 'moving' : 'working';
    unit.defendPoint = nextOrder.defendPoint ?? null;
    unit.delay = 0;
    unit.sinceWork = 0;
    unit.lastWorked = null;
    unit.previous = null;
    unit.retreating = false;
    return true;
  }

  function finishRefill(unit) {
    const resume = unit.resumeOrder;
    unit.resumeOrder = null;
    if (!resume) {
      if (startNextQueuedOrder(unit)) return;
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
    } else if (!startNextQueuedOrder(unit)) {
      unit.status = 'idle';
    }
  }

  function tryRetreatFromHeat(unit) {
    const safeHeat = GROUND_TOOLS[unit.tool].heatLimit * 0.7;
    for (const dist of [10, 18]) {
      for (let k = 0; k < 8; k++) {
        const angle = (k * Math.PI) / 4;
        const candidate = { x: unit.x + Math.cos(angle) * dist, z: unit.z + Math.sin(angle) * dist };
        const s = sampleGround(candidate.x, candidate.z);
        if (!canCross(unit.tool, s.terrain) || s.heat >= safeHeat) continue;
        const escapePath = sampleRoute([unit, candidate]).path;
        if (!escapePath.every(p => canCross(unit.tool, sampleGround(p.x, p.z).terrain))) continue;
        unit.path = escapePath;
        unit.workStart = escapePath.length;
        unit.next = 1;
        unit.delay = 0;
        unit.defendPoint = null;
        unit.status = 'moving';
        unit.retreating = true;
        return true;
      }
    }
    return false;
  }

  function tryRerouteAroundFire(unit) {
    if (!unit.path || unit.next >= unit.path.length) return false;
    let resumeIdx = -1;
    for (let i = unit.next; i < unit.path.length; i++) {
      const p = unit.path[i];
      if (!isHot(unit.tool, p) && canCross(unit.tool, sampleGround(p.x, p.z).terrain)) {
        resumeIdx = i;
        break;
      }
    }
    if (resumeIdx === -1) return false;
    const routed = findGroundPath(unit.tool, unit, unit.path[resumeIdx], sampleGround, { avoidHeat: true, maxExpanded: 2500 });
    if (!routed) return false;
    const detour = sampleRoute(routed).path.slice(0, -1);
    const tail = unit.path.slice(resumeIdx);
    const prevWorkStart = unit.workStart;
    unit.path = [...detour, ...tail];
    unit.workStart = unit.status === 'refilling'
      ? unit.path.length
      : Math.max(detour.length, detour.length + Math.max(0, prevWorkStart - resumeIdx));
    unit.next = 1;
    unit.delay = 0;
    return true;
  }

  function stepTruckSystems(unit, dt) {
    unit.refillRetryTimer = Math.max(0, (unit.refillRetryTimer ?? 0) - dt);
    if (unit.sprayTarget) {
      unit.sprayTarget.timer -= dt;
      if (unit.sprayTarget.timer <= 0) unit.sprayTarget = null;
    }

    if (config.enableWaterTank) {
      const minWater = Math.min(CANNON_WATER_COST, WORK_WATER_COST);
      const bank = findWaterPoint ? findWaterPoint(unit.x, unit.z) : null;
      const nearWater = Boolean(bank && Math.hypot(bank.x - unit.x, bank.z - unit.z) <= REFILL_PROXIMITY);
      if (nearWater && unit.water < TRUCK_WATER_MAX) {
        unit.water = Math.min(TRUCK_WATER_MAX, unit.water + REFILL_RATE * dt);
        if (unit.status === 'no-water' && unit.water >= minWater) {
          unit.status = unit.defendPoint ? 'defending' : 'idle';
        }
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
      if (unit.water < minWater && unit.status !== 'refilling' && unit.refillRetryTimer <= 0) {
        if (startRefill(unit)) {
          unit.refillRetryTimer = 0;
        } else {
          unit.refillRetryTimer = REFILL_RETRY_SECONDS;
          if (unit.status !== 'no-water') {
            unit.status = 'no-water';
            onAlert?.(unit, 'no-water');
          }
        }
      }
    }

    let firedAtFire = false;
    if (config.enableTruckCannon && unit.status !== 'refilling' && unit.status !== 'no-water' && unit.status !== 'cut-off' && findFireTarget) {
      unit.cannonCooldown = Math.max(0, unit.cannonCooldown - dt);
      if (unit.cannonCooldown <= 0 && (!config.enableWaterTank || unit.water >= CANNON_WATER_COST)) {
        const target = findFireTarget(unit.x, unit.z, TRUCK_CANNON_RANGE);
        if (target) {
          firedAtFire = true;
          queueAction({
            action: 'water',
            source: 'ground',
            gx: target.gx,
            gz: target.gz,
            radius: 6,
            strength: 1.1
          });
          if (config.enableWaterTank) unit.water = Math.max(0, unit.water - CANNON_WATER_COST);
          unit.sprayTarget = { x: target.x, z: target.z, timer: 0.6 };
          unit.cannonCooldown = CANNON_COOLDOWN;
          onCannonFire?.(unit, target);
        }
      }
    }

    if (!firedAtFire && unit.prewet && config.enableTruckCannon && (unit.status === 'defending' || unit.status === 'idle') && findDryTarget) {
      unit.prewetCooldown = Math.max(0, (unit.prewetCooldown ?? 0) - dt);
      if (unit.prewetCooldown <= 0 && (!config.enableWaterTank || unit.water >= PREWET_WATER_RESERVE)) {
        const dryTarget = findDryTarget(unit.x, unit.z, TRUCK_CANNON_RANGE);
        if (dryTarget) {
          queueAction({
            action: 'water',
            source: 'ground',
            gx: dryTarget.gx,
            gz: dryTarget.gz,
            radius: 5,
            strength: 0.65
          });
          if (config.enableWaterTank) unit.water = Math.max(0, unit.water - PREWET_WATER_COST);
          unit.sprayTarget = { x: dryTarget.x, z: dryTarget.z, timer: 0.5, prewet: true };
          unit.prewetCooldown = PREWET_COOLDOWN;
          onCannonFire?.(unit, { ...dryTarget, prewet: true });
        } else {
          unit.prewetCooldown = 0.8;
        }
      }
    }
  }

  function updateUnit(unit, dt) {
    unit.rerouteTimer = Math.max(0, (unit.rerouteTimer ?? 0) - dt);
    if (unit.tool === 'truck') stepTruckSystems(unit, dt);
    if (unit.status === 'idle' || unit.status === 'defending' || unit.status === 'no-water') {
      if (isHot(unit.tool, unit)) {
        if (config.enablePathfinding && tryRetreatFromHeat(unit)) {
          onAlert?.(unit, 'retreat');
        } else {
          unit.preHazardStatus = unit.status;
          unit.status = 'cut-off';
          onAlert?.(unit, 'cut-off');
          return;
        }
      } else {
        return;
      }
    }
    if (unit.status === 'cut-off' && (!unit.path || unit.next >= unit.path.length)) {
      if (!isHot(unit.tool, unit)) {
        unit.status = unit.preHazardStatus ?? (unit.defendPoint ? 'defending' : 'idle');
        unit.preHazardStatus = null;
      }
      return;
    }
    if (unit.status === 'refilling' && (!unit.path || unit.next >= unit.path.length)) return;
    if (!unit.path) return;

    if (unit.delay > 0) {
      const delay = Math.min(dt, unit.delay);
      unit.delay -= delay;
      dt -= delay;
    }
    while (dt > 0 && unit.next < unit.path.length) {
      const target = unit.path[unit.next];
      if (!unit.retreating && isHot(unit.tool, target)) {
        const cutOff = isHot(unit.tool, unit) || (unit.previous && isHot(unit.tool, unit.previous));
        if (!cutOff && config.enablePathfinding && unit.rerouteTimer <= 0) {
          unit.rerouteTimer = REROUTE_RETRY_SECONDS;
          if (tryRerouteAroundFire(unit)) continue;
        }
        const prevStatus = unit.status;
        unit.status = cutOff ? 'cut-off' : 'blocked';
        if (cutOff && prevStatus !== 'cut-off') onAlert?.(unit, 'cut-off');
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
      unit.retreating = false;
      if (unit.status === 'refilling') {
        if (unit.water >= TRUCK_WATER_MAX) finishRefill(unit);
      } else if (startNextQueuedOrder(unit)) {
        return;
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
    unit.queuedOrders = [];
    unit.defendPoint = null;
    unit.resumeOrder = null;
    unit.sprayTarget = null;
    unit.refillRetryTimer = 0;
    unit.rerouteTimer = 0;
    unit.preHazardStatus = null;
    unit.retreating = false;
    return true;
  }

  function setUnitPrewet(unitId, enabled) {
    const unit = units.get(unitId);
    if (!unit || unit.tool !== 'truck') return false;
    unit.prewet = Boolean(enabled);
    unit.prewetCooldown = 0;
    return unit.prewet;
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
    configure, prepare, dispatch, cancelUnit, recallUnit, setUnitPrewet, getSummary, units,
    update(dt) { for (const unit of units.values()) updateUnit(unit, dt); },
    clear() { units.clear(); }
  };
}
