import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene } from 'three';
import { MAX_DROP_LENGTH, createDropRoute } from '../../src/game/air-drop.js';
import { TRUCK_CANNON_RANGE, TRUCK_WATER_MAX, createGroundFleet, findNearestWaterSource } from '../../src/game/ground-fleet.js';
import { findGroundPath, groundSpeed, planGroundRoute, validateWorkPath } from '../../src/game/ground-route.js';
import { MISSIONS } from '../../src/game/scenarios.js';
import { RETARDANT_RELOAD_SECONDS, createAircraft } from '../../src/render/aircraft.js';
import { HELI_DIP_SECONDS, HELI_DROP_SECONDS, createHelicopters } from '../../src/render/helicopter.js';
import { GRID_N } from '../../src/config.js';
import { gridToWorld, worldToGrid } from '../../src/world/coordinates.js';
import { generateWorldData } from '../../src/world/generate.js';
import { findRiverLanes, nearestRiverLane } from '../../src/world/river-lanes.js';
import { LAND, RIVER, ROAD, ROCK, SCREE, WETLAND } from '../../src/world/terrain-types.js';

const plain = { terrain: LAND, slope: 0, heat: 22 };

test('the route planner checks intermediate obstacles and accepts a drawn detour', () => {
  const start = { x: 0, z: 0 };
  const end = { x: 15, z: 0 };
  const obstacle = (x, z) => ({ ...plain, terrain: x > 5 && x < 10 && z < 4 ? ROCK : LAND });
  assert.match(planGroundRoute('truck', [start, end], obstacle).error, /Skała/);
  const detour = planGroundRoute('truck', [start, { x: 4, z: 5 }, { x: 12, z: 5 }, end], obstacle);
  assert.ok(detour.path.length > 10);
  assert.ok(detour.cost > 40);
  assert.ok(detour.path.some(point => point.z === 5));
  assert.match(planGroundRoute('firebreak', [start, end], () => ({ ...plain, terrain: RIVER })).error, /Rzeka/);
  assert.match(planGroundRoute('truck', [start, end], () => ({ ...plain, terrain: WETLAND })).error, /Mokradło/);
  assert.ok(planGroundRoute('firebreak', [start, end], () => ({ ...plain, terrain: WETLAND })).path);
});

test('vehicles move more slowly on steeper ground and loose scree', () => {
  for (const tool of ['firebreak', 'truck']) {
    const level = groundSpeed(tool, plain);
    assert.ok(groundSpeed(tool, { ...plain, slope: 0.6 }) < level / 2);
    assert.ok(groundSpeed(tool, { ...plain, terrain: SCREE }) < level);
  }
});

test('a truck works after arrival, can be cut off and resumes when the path cools', () => {
  const actions = [];
  let hazard = x => x >= 8 && x < 14;
  const fleet = createGroundFleet({
    sampleGround: x => ({ ...plain, heat: hazard(x) ? 550 : 22 }),
    queueAction: action => actions.push(action),
    onWork: () => {}
  });
  const order = fleet.prepare('truck', [{ x: 0, z: 0 }, { x: 24, z: 0 }]);
  fleet.dispatch('truck', order);
  fleet.update(0.25);
  assert.equal(actions.length, 0);
  fleet.update(2);
  const truck = fleet.units.get('truck');
  assert.equal(truck.status, 'blocked');
  const stopped = truck.x;
  assert.ok(stopped > 4 && stopped < 8);
  assert.ok(actions.every(action => action.action === 'water' && action.gx < worldToGrid(8, 0).gx));
  hazard = x => x >= 6 && x < 14;
  fleet.update(1);
  assert.equal(truck.status, 'cut-off');
  assert.equal(truck.x, stopped);
  hazard = () => false;
  fleet.update(3);
  assert.equal(truck.status, 'idle');
  assert.equal(truck.x, 24);
  assert.deepEqual(actions.at(-1), {
    action: 'water', source: 'ground', ...worldToGrid(24, 0), radius: 5, strength: 0.85
  });
});

test('a parked bulldozer drives to its next route before cutting a new firebreak', () => {
  const actions = [];
  const fleet = createGroundFleet({ sampleGround: () => plain, queueAction: action => actions.push(action), onWork: () => {} });
  fleet.dispatch('firebreak', fleet.prepare('firebreak', [{ x: 0, z: 0 }, { x: 10, z: 0 }]));
  fleet.update(4);
  assert.equal(fleet.units.get('firebreak').x, 10);
  const previous = actions.length;
  fleet.dispatch('firebreak', fleet.prepare('firebreak', [{ x: 30, z: 0 }, { x: 35, z: 0 }]));
  fleet.update(1);
  assert.equal(actions.length, previous);
  assert.equal(fleet.units.get('firebreak').status, 'moving');
  fleet.update(4);
  assert.equal(fleet.units.get('firebreak').status, 'idle');
  assert.equal(actions[previous].gx, worldToGrid(30, 0).gx);
  assert.ok(actions.every(action => action.action === 'firebreak'));
});

test('every mission has a straight river corridor with a clear hull margin', () => {
  for (const scenario of Object.values(MISSIONS)) {
    const world = generateWorldData(scenario);
    const lanes = findRiverLanes(world);
    assert.ok(lanes.length > 0, scenario.id);
    const lane = nearestRiverLane(lanes, { x: 0, z: 100 });
    for (let step = 0; step <= 20; step++) {
      const t = step / 20;
      const x = lane.entry.x * (1 - t) + lane.exit.x * t;
      const z = lane.entry.z * (1 - t) + lane.exit.z * t;
      const { gx, gz } = worldToGrid(x, z);
      assert.equal(world.riverMask[gz * GRID_N + gx], 1, scenario.id);
    }
  }
});

test('the same Canadair turns, scoops only above water and becomes available again', () => {
  const scene = new Scene();
  const world = generateWorldData(MISSIONS.sandbox);
  const lanes = findRiverLanes(world);
  const actions = [];
  const spray = [];
  const aircraft = createAircraft(scene, {
    queueAction: action => actions.push(action),
    sampleHeightWorld: () => 0.8,
    findLane: point => nearestRiverLane(lanes, point),
    cruiseHeight: () => 75,
    onScooping: point => spray.push(point),
    playTone: () => {}
  });
  const start = gridToWorld(50, 80);
  const end = gridToWorld(85, 100);
  const route = createDropRoute(start, end);
  assert.ok(aircraft.canDispatch('water', route));
  aircraft.spawnAircraftDrop(route, 'water');
  const model = scene.children[0];
  assert.equal(aircraft.canDispatch('water', route), false);
  assert.ok(aircraft.canDispatch('retardant', route));
  const stages = new Set([aircraft.waterStatus]);
  for (let i = 0; i < 250 && aircraft.waterStatus !== 'ready'; i++) {
    aircraft.update(0.1);
    stages.add(aircraft.waterStatus);
  }
  assert.deepEqual([...stages], ['drop', 'turn', 'descend', 'scoop', 'climb', 'ready']);
  assert.equal(actions.length, route.intervals + 1);
  assert.ok(spray.length > 7);
  for (const point of spray) {
    const { gx, gz } = worldToGrid(point.x, point.z);
    assert.equal(world.riverMask[gz * GRID_N + gx], 1);
    assert.ok(Math.abs(point.y - 3) < 0.01);
  }
  aircraft.spawnAircraftDrop(route, 'water');
  assert.equal(aircraft.waterStatus, 'approach');
  assert.deepEqual(scene.children, [model]);
  aircraft.update(30);
  assert.equal(actions.length, 2 * (route.intervals + 1));
  aircraft.clear();
  assert.equal(scene.children.length, 0);
  assert.equal(aircraft.waterStatus, 'ready');
});

test('A* routes around rock walls and validates live work paths', () => {
  const sample = (x, z) => ({
    ...plain,
    terrain: Math.abs(x) < 4 && z > -20 && z < 20 ? ROCK : LAND
  });
  assert.equal(validateWorkPath('truck', [{ x: -10, z: 0 }, { x: 10, z: 0 }], sample).ok, false);
  assert.equal(validateWorkPath('truck', [{ x: -10, z: 30 }, { x: 10, z: 30 }], sample).ok, true);

  const routed = findGroundPath('truck', { x: -15, z: 0 }, { x: 15, z: 0 }, sample);
  assert.ok(routed && routed.length >= 3);
  assert.ok(routed.some(p => Math.abs(p.z) >= 18));

  const plan = planGroundRoute('truck', [{ x: 15, z: 0 }, { x: 25, z: 0 }], sample, { x: -15, z: 0 }, { usePathfinding: true });
  assert.ok(!plan.error);
  assert.ok(plan.workStart > 0);
  assert.ok(plan.path.every(p => sample(p.x, p.z).terrain !== ROCK));
});

test('A* routes a vehicle across a sandbox river bridge to reach the opposite bank', () => {
  const world = generateWorldData(MISSIONS.sandbox);
  const sample = (x, z) => {
    const { gx, gz } = worldToGrid(x, z);
    const cell = gz * GRID_N + gx;
    return {
      terrain: world.bridgeMask[cell] ? ROAD : world.riverMask[cell] ? RIVER : world.roadMask[cell] ? ROAD : world.terrainMask[cell],
      slope: Math.hypot(world.slopeX[cell], world.slopeZ[cell]),
      heat: 22
    };
  };
  const routed = findGroundPath('truck', { x: -45, z: 50 }, { x: 85, z: 50 }, sample, { maxExpanded: 8000 });
  assert.ok(routed && routed.length >= 2);
  const crossed = routed.some(p => Math.abs(p.z - 56) < 12);
  assert.ok(crossed, 'expected route to use the bridge near z=56');
});

test('multi-unit fleet deploys up to limits, picks nearest idle unit, cancels and recalls', () => {
  const actions = [];
  const fleet = createGroundFleet({
    sampleGround: () => plain,
    queueAction: action => actions.push(action),
    onWork: () => {}
  });
  fleet.configure({ limits: { firebreak: 3, truck: 4 }, enablePathfinding: true });

  for (let i = 0; i < 3; i++) {
    const z = i * 20;
    const plan = fleet.prepare('firebreak', [{ x: 0, z }, { x: 30, z }]);
    assert.ok(!plan.error);
    fleet.dispatch('firebreak', plan);
  }
  assert.equal(fleet.units.size, 3);
  assert.match(fleet.prepare('firebreak', [{ x: 0, z: 80 }, { x: 20, z: 80 }]).error, /zajęte/);

  fleet.update(10);
  const reused = fleet.prepare('firebreak', [{ x: 32, z: 40 }, { x: 40, z: 40 }]);
  assert.equal(reused.unitId, 'firebreak-3');

  const summary = fleet.getSummary();
  assert.equal(summary.firebreak.total, 3);
  assert.equal(summary.firebreak.deployed, 3);
  assert.equal(summary.firebreak.idle, 3);

  fleet.dispatch('firebreak', reused);
  assert.equal(fleet.units.get('firebreak-3').status, 'moving');
  fleet.cancelUnit('firebreak-3');
  assert.equal(fleet.units.get('firebreak-3').status, 'idle');
  fleet.recallUnit('firebreak-3');
  assert.equal(fleet.units.size, 2);
});

test('fire truck sprays nearby fire with its 20 m cannon, depletes water, refills at river and resumes', () => {
  const actions = [];
  const splashes = [];
  let fireActive = true;
  const fleet = createGroundFleet({
    sampleGround: () => plain,
    queueAction: action => actions.push(action),
    onWork: () => {},
    findFireTarget: (wx, wz, range) => {
      if (!fireActive) return null;
      const dist = Math.hypot(12 - wx, 0 - wz);
      return dist <= range ? { x: 12, z: 0, ...worldToGrid(12, 0) } : null;
    },
    findWaterPoint: () => ({ x: -30, z: 0 }),
    onCannonFire: (_unit, target) => splashes.push(target)
  });
  fleet.configure({
    limits: { firebreak: 1, truck: 2 },
    enablePathfinding: true,
    enableTruckCannon: true,
    enableWaterTank: true
  });

  const plan = fleet.prepare('truck', [{ x: 0, z: 0 }, { x: 0.5, z: 0 }]);
  assert.equal(plan.isClickDefend, true);
  fleet.dispatch('truck', plan);
  fleet.update(1.0);
  const truck = fleet.units.get('truck-1');
  assert.equal(truck.status, 'defending');
  assert.ok(actions.length >= 1);
  assert.ok(splashes.length >= 1);
  assert.ok(truck.water < TRUCK_WATER_MAX);
  assert.ok(TRUCK_CANNON_RANGE >= 20);

  truck.water = 2;
  fireActive = false;
  fleet.update(0.1);
  assert.equal(truck.status, 'refilling');
  for (let i = 0; i < 80; i++) fleet.update(0.1);
  assert.equal(truck.water, TRUCK_WATER_MAX);
  assert.ok(truck.status === 'moving' || truck.status === 'defending');
});

test('air drop routes clamp to MAX_DROP_LENGTH and multi-aircraft fleets enforce tanker reload cooldowns', () => {
  const clamped = createDropRoute({ x: -100, z: 0 }, { x: 100, z: 0 }, { maxLength: MAX_DROP_LENGTH });
  assert.ok(Math.abs(clamped.length - MAX_DROP_LENGTH) < 1e-6);

  const scene = new Scene();
  const world = generateWorldData(MISSIONS.sandbox);
  const lanes = findRiverLanes(world);
  const curtains = [];
  const aircraft = createAircraft(scene, {
    queueAction: () => {},
    sampleHeightWorld: () => 0.8,
    findLane: point => nearestRiverLane(lanes, point),
    cruiseHeight: () => 75,
    onDropRelease: (_pos, _dir, type) => curtains.push(type),
    playTone: () => {}
  });
  aircraft.setLimits({ water: 2, retardant: 2 });

  const shortRoute = createDropRoute({ x: -20, z: 0 }, { x: 20, z: 0 }, { maxLength: MAX_DROP_LENGTH });
  assert.ok(aircraft.canDispatch('water', shortRoute));
  aircraft.spawnAircraftDrop(shortRoute, 'water');
  assert.ok(aircraft.canDispatch('water', shortRoute));
  aircraft.spawnAircraftDrop(shortRoute, 'water');
  assert.equal(aircraft.canDispatch('water', shortRoute), false);
  assert.equal(aircraft.fleetStatus.water.ready, 0);

  aircraft.spawnAircraftDrop(shortRoute, 'retardant');
  aircraft.spawnAircraftDrop(shortRoute, 'retardant');
  assert.equal(aircraft.canDispatch('retardant', shortRoute), false);
  assert.equal(aircraft.fleetStatus.retardant.ready, 0);

  aircraft.update(8);
  assert.ok(curtains.includes('water'));
  assert.ok(curtains.includes('retardant'));
  assert.ok(aircraft.fleetStatus.retardant.reloading >= 1);
  assert.equal(aircraft.canDispatch('retardant', shortRoute), false);

  aircraft.update(RETARDANT_RELOAD_SECONDS + 2);
  assert.equal(aircraft.canDispatch('retardant', shortRoute), true);
  assert.equal(aircraft.fleetStatus.retardant.ready, 2);
});

test('all missions configure unified fleets and fire trucks refill at intact water tanks before falling back to rivers', () => {
  for (const mission of Object.values(MISSIONS)) {
    assert.ok(mission.fleet, mission.id);
    assert.equal(mission.maxDropLength, 85, mission.id);
    assert.equal(mission.truckCannon, true, mission.id);
    assert.equal(mission.truckWaterTank, true, mission.id);
    const lanes = findRiverLanes(generateWorldData(mission));
    assert.ok(lanes.length > 0, mission.id);
  }

  const river = [{ x: -60, z: 0 }];
  const intactTank = [{ type: 'tank', x: 20, z: 0, destroyed: false }];
  const nearTank = findNearestWaterSource(0, 0, river, intactTank, () => plain);
  assert.ok(Math.abs(nearTank.x - 14) < 1e-6 && Math.abs(nearTank.z) < 1e-6);

  const destroyedTank = [{ type: 'tank', x: 20, z: 0, destroyed: true }];
  assert.deepEqual(findNearestWaterSource(0, 0, river, destroyedTank, () => plain), river[0]);

  const burningSample = x => ({ ...plain, heat: x > 5 ? 400 : 22 });
  assert.deepEqual(findNearestWaterSource(0, 0, river, intactTank, burningSample), river[0]);
});

test('helicopters drop precision water, dip at water sources, enforce fleet limits and become ready again', () => {
  const scene = new Scene();
  const actions = [];
  const curtains = [];
  const dips = [];
  const helis = createHelicopters(scene, {
    queueAction: action => actions.push(action),
    sampleHeightWorld: () => 5,
    playTone: () => {},
    findWaterPoint: () => ({ x: 40, z: 0 }),
    onDropRelease: (_pos, _dir, type) => curtains.push(type),
    onDipWater: point => dips.push(point)
  });
  helis.setLimit(2);
  assert.equal(helis.fleetStatus.ready, 2);

  assert.ok(helis.dispatch({ x: 0, z: 0 }));
  assert.ok(helis.dispatch({ x: 10, z: 20 }));
  assert.equal(helis.canDispatch({ x: 20, z: 20 }), false);
  assert.equal(helis.fleetStatus.ready, 0);

  for (let i = 0; i < 80; i++) helis.update(0.2);
  assert.equal(actions.length, 2);
  assert.ok(actions.every(a => a.action === 'water' && a.source === 'helicopter' && a.radius === 8));
  assert.equal(curtains.length, 2);
  assert.ok(dips.length >= 2);
  assert.equal(helis.fleetStatus.ready, 2);
  assert.ok(HELI_DROP_SECONDS > 0 && HELI_DIP_SECONDS > 0);

  helis.clear();
  assert.equal(scene.children.length, 0);
});

test('preferredUnitId redirects a specific busy or defending unit instead of an idle one', () => {
  const fleet = createGroundFleet({
    sampleGround: () => plain,
    queueAction: () => {},
    onWork: () => {}
  });
  fleet.configure({ limits: { firebreak: 2, truck: 2 }, enablePathfinding: true, enableTruckCannon: true });
  const first = fleet.prepare('truck', [{ x: 0, z: 0 }, { x: 0.5, z: 0 }]);
  fleet.dispatch('truck', first);
  const second = fleet.prepare('truck', [{ x: 40, z: 0 }, { x: 40.5, z: 0 }]);
  fleet.dispatch('truck', second);
  fleet.update(1);
  assert.equal(fleet.units.get('truck-1').status, 'defending');
  fleet.cancelUnit('truck-2');
  assert.equal(fleet.units.get('truck-2').status, 'idle');

  const redirect = fleet.prepare('truck', [{ x: 10, z: 10 }, { x: 20, z: 10 }], { preferredUnitId: 'truck-1' });
  assert.equal(redirect.unitId, 'truck-1');
});

test('empty truck throttles refill A* retries when cut off from water and enters no-water status', () => {
  const alerts = [];
  let waterChecks = 0;
  const wallSample = x => ({
    ...plain,
    terrain: Math.abs(x + 15) < 4 ? ROCK : LAND
  });
  const fleet = createGroundFleet({
    sampleGround: wallSample,
    queueAction: () => {},
    onWork: () => {},
    findWaterPoint: () => {
      waterChecks++;
      return { x: -40, z: 0 };
    },
    onAlert: (unit, kind) => alerts.push({ id: unit.id, kind })
  });
  fleet.configure({
    limits: { firebreak: 1, truck: 2 },
    enablePathfinding: true,
    enableTruckCannon: true,
    enableWaterTank: true
  });

  const plan = fleet.prepare('truck', [{ x: 0, z: 0 }, { x: 0.5, z: 0 }]);
  assert.equal(plan.cost, 68);
  fleet.dispatch('truck', plan);
  const truck = fleet.units.get('truck-1');
  truck.water = 0;

  for (let i = 0; i < 10; i++) fleet.update(0.1);
  assert.equal(truck.status, 'no-water');
  assert.deepEqual(alerts, [{ id: 'truck-1', kind: 'no-water' }]);
  const checksAfter1s = waterChecks;
  assert.ok(checksAfter1s <= 11);

  for (let i = 0; i < 22; i++) fleet.update(0.1);
  assert.equal(truck.status, 'no-water');
  assert.equal(waterChecks, checksAfter1s + 23);
  assert.deepEqual(alerts, [{ id: 'truck-1', kind: 'no-water' }]);
});

test('blocked unit reroutes around fire and standing unit retreats from advancing fire', () => {
  const alerts = [];
  let fireZone = () => false;
  const fleet = createGroundFleet({
    sampleGround: (x, z) => ({ ...plain, heat: fireZone(x, z) ? 600 : 22 }),
    queueAction: () => {},
    onWork: () => {},
    onAlert: (unit, kind) => alerts.push({ id: unit.id, kind })
  });
  fleet.configure({
    limits: { firebreak: 1, truck: 2 },
    enablePathfinding: true,
    enableTruckCannon: true,
    enableWaterTank: false
  });

  const route = fleet.prepare('truck', [{ x: -20, z: 0 }, { x: 20, z: 0 }]);
  fleet.dispatch('truck', route);
  const truck = fleet.units.get('truck-1');
  fleet.update(0.7);
  fireZone = (x, z) => x > -6 && x < 6 && Math.abs(z) < 8;
  for (let i = 0; i < 50; i++) fleet.update(0.2);
  assert.notEqual(truck.status, 'blocked');
  assert.ok(truck.x > 10, `expected truck to detour past fire, got x=${truck.x}`);

  fireZone = () => false;
  const defenderPlan = fleet.prepare('truck', [{ x: 0, z: 30 }, { x: 0.5, z: 30 }]);
  fleet.dispatch('truck', defenderPlan);
  const defender = fleet.units.get(defenderPlan.unitId);
  fleet.update(5.0);
  assert.equal(defender.status, 'defending');

  fireZone = (x, z) => Math.hypot(x - defender.x, z - defender.z) < 5;
  fleet.update(0.1);
  assert.ok(alerts.some(a => a.id === defender.id && a.kind === 'retreat'));
  for (let i = 0; i < 15; i++) fleet.update(0.2);
  assert.ok(Math.hypot(defender.x - 0, defender.z - 30) >= 8);
});

test('selected ground units can queue chained orders with append and clear queue on cancel', () => {
  const actions = [];
  const fleet = createGroundFleet({
    sampleGround: () => plain,
    queueAction: action => actions.push(action),
    onWork: () => {}
  });
  fleet.configure({ limits: { firebreak: 2, truck: 1 }, enablePathfinding: true });

  const first = fleet.prepare('firebreak', [{ x: 0, z: 0 }, { x: 12, z: 0 }]);
  fleet.dispatch('firebreak', first);
  const dozer = fleet.units.get('firebreak-1');
  assert.equal(dozer.queuedOrders.length, 0);

  const second = fleet.prepare('firebreak', [{ x: 12, z: 0 }, { x: 12, z: 12 }], { preferredUnitId: dozer.id, append: true });
  assert.equal(second.append, true);
  assert.equal(second.unitId, dozer.id);
  fleet.dispatch('firebreak', second);
  assert.equal(dozer.queuedOrders.length, 1);

  for (let i = 0; i < 60; i++) fleet.update(0.2);
  assert.equal(dozer.queuedOrders.length, 0);
  assert.equal(dozer.status, 'idle');
  assert.ok(Math.hypot(dozer.x - 12, dozer.z - 12) < 1.5);
  assert.ok(actions.length >= 4);

  const next = fleet.prepare('firebreak', [{ x: 12, z: 12 }, { x: 24, z: 12 }], { preferredUnitId: dozer.id });
  fleet.dispatch('firebreak', next);
  const queued = fleet.prepare('firebreak', [{ x: 24, z: 12 }, { x: 24, z: 24 }], { preferredUnitId: dozer.id, append: true });
  fleet.dispatch('firebreak', queued);
  assert.equal(dozer.queuedOrders.length, 1);
  fleet.cancelUnit(dozer.id);
  assert.equal(dozer.queuedOrders.length, 0);
  assert.equal(dozer.status, 'idle');
});

test('fire truck prewet mode wets dry surroundings while keeping a water reserve and prioritizing active fire', () => {
  const actions = [];
  const fired = [];
  let hasFire = false;
  const fleet = createGroundFleet({
    sampleGround: () => plain,
    queueAction: action => actions.push(action),
    onWork: () => {},
    findFireTarget: () => hasFire ? { x: 10, z: 0, ...worldToGrid(10, 0), temp: 520 } : null,
    findDryTarget: () => ({ x: 6, z: 4, ...worldToGrid(6, 4), temp: 22 }),
    onCannonFire: (_unit, target) => fired.push(target)
  });
  fleet.configure({
    limits: { firebreak: 1, truck: 2 },
    enablePathfinding: true,
    enableTruckCannon: true,
    enableWaterTank: true
  });

  const plan = fleet.prepare('truck', [{ x: 0, z: 0 }, { x: 0.5, z: 0 }]);
  fleet.dispatch('truck', plan);
  const truck = fleet.units.get('truck-1');
  fleet.update(1.0);
  assert.equal(truck.status, 'defending');
  actions.length = 0;

  assert.equal(fleet.setUnitPrewet(truck.id, true), true);
  fleet.update(0.2);
  assert.equal(actions.length, 1);
  assert.equal(fired[0].prewet, true);
  assert.equal(actions[0].strength, 0.65);
  assert.ok(truck.water < TRUCK_WATER_MAX);

  // Reserve stops prewet before emptying tank
  truck.water = 15;
  fleet.update(2.0);
  assert.equal(actions.length, 1);

  // Active fire still takes priority and fires normal stronger stream
  truck.water = 60;
  hasFire = true;
  fleet.update(0.2);
  assert.equal(actions.length, 2);
  assert.ok(!fired[1].prewet);
  assert.equal(actions[1].strength, 1.1);
});
