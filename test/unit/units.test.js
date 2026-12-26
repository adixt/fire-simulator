import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene } from 'three';
import { createDropRoute } from '../../src/game/air-drop.js';
import { createGroundFleet } from '../../src/game/ground-fleet.js';
import { groundSpeed, planGroundRoute } from '../../src/game/ground-route.js';
import { MISSIONS } from '../../src/game/scenarios.js';
import { createAircraft } from '../../src/render/aircraft.js';
import { GRID_N } from '../../src/config.js';
import { gridToWorld, worldToGrid } from '../../src/world/coordinates.js';
import { generateWorldData } from '../../src/world/generate.js';
import { findRiverLanes, nearestRiverLane } from '../../src/world/river-lanes.js';
import { LAND, RIVER, ROCK, SCREE, WETLAND } from '../../src/world/terrain-types.js';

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
