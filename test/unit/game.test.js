import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HALF_WORLD } from '../../src/config.js';
import { createDropRoute, isAirDropTool } from '../../src/game/air-drop.js';
import { DAY_LENGTH_SECONDS, sampleDayCycle } from '../../src/game/day-cycle.js';
import { createMission } from '../../src/game/mission.js';
import { createStorm } from '../../src/game/storm.js';
import { createTools } from '../../src/game/tools.js';
import { worldToGrid } from '../../src/world/coordinates.js';

const start = { x: -72, z: 90 };
const end = { x: 42, z: -16 };

function snapshot({ burnedPct = 0, buildingTemps = [22], nearbyTemps = buildingTemps } = {}) {
  const stats = { burnedPct, burnedHa: burnedPct / 10, totalPowerMW: 12, physicsMs: 3 };
  return { stats, buildingTemps, nearbyTemps };
}

test('drag routes preserve both endpoints and direction with at most seven metres between drops', () => {
  const route = createDropRoute(start, end);
  assert.deepEqual(route.start, start);
  assert.deepEqual(route.end, end);
  assert.ok(route.length / route.intervals <= 7);
  assert.ok(Math.abs(Math.hypot(route.dirX, route.dirZ) - 1) < 1e-10);
  const reverse = createDropRoute(end, start);
  assert.equal(reverse.dirX, -route.dirX);
  assert.equal(reverse.dirZ, -route.dirZ);
});

test('a click uses the quick flight and clips the route at the map edge', () => {
  const point = { x: 4, z: 6 };
  const quick = createDropRoute(point, point);
  assert.ok(Math.abs(quick.length - 40) < 1e-10);
  const nearCorner = createDropRoute({ x: HALF_WORLD - 1, z: -HALF_WORLD + 1 });
  assert.ok(nearCorner.length > 0 && nearCorner.length <= 40);
  for (const { x, z } of [nearCorner.start, nearCorner.end]) {
    assert.ok(Math.abs(x) <= HALF_WORLD && Math.abs(z) <= HALF_WORLD);
  }
  assert.deepEqual(['water', 'retardant', 'firebreak', 'inspect'].map(isAirDropTool), [true, true, false, false]);
});

test('a sortie charges once and insufficient budget prevents a second take-off', () => {
  const mission = createMission();
  mission.start('canyon');
  const flights = [];
  const notices = [];
  const tools = createTools({
    spend: mission.spend,
    spawnAircraft: (route, type) => flights.push({ route, type }),
    showToast: message => notices.push(message)
  });
  mission.spend(950);
  tools.airDrop('water', start, end);
  assert.equal(mission.budget, 30);
  assert.equal(flights[0].type, 'water');
  assert.deepEqual(flights[0].route.end, end);
  tools.airDrop('retardant', end, start);
  assert.equal(flights.length, 1);
  assert.equal(mission.budget, 30);
  assert.match(notices.at(-1), /220 pkt/);
});

test('ground tools share cell coordinates and apply the correct drag cost', () => {
  const requests = [];
  const charges = [];
  const inspections = [];
  const steam = [];
  const tools = createTools({
    spend: cost => { charges.push(cost); return true; },
    queue: request => requests.push(request),
    inspect: (...coordinates) => inspections.push(coordinates),
    spawnSmoke: (...args) => steam.push(args),
    showToast: () => {},
    playTone: () => {}
  });
  const point = { ...start, y: 12 };
  const { gx, gz } = worldToGrid(point.x, point.z);
  tools.use('inspect', point, false);
  tools.use('ignite', point, true);
  tools.use('firebreak', point, false);
  tools.use('firebreak', point, true);
  tools.use('truck', point, true);
  assert.deepEqual(inspections, [[gx, gz]]);
  assert.deepEqual(charges, [60, 8, 8]);
  assert.deepEqual(requests.map(({ action }) => action), ['ignite', 'firebreak', 'firebreak', 'water']);
  assert.ok(requests.every(action => action.gx === gx && action.gz === gz));
  assert.deepEqual(steam, [[point.x, 13.5, point.z, 3.2, true]]);
});

test('mission time, regeneration, grade and reset are independent of render speed', () => {
  const mission = createMission();
  mission.start('village');
  assert.equal(mission.spend(120), true);
  mission.advance(90, 45);
  assert.equal(mission.elapsed, 90);
  assert.equal(mission.budget, 1710);
  assert.equal(mission.evaluate(), null);
  mission.recordSnapshot(snapshot({ burnedPct: 20 }));
  mission.advance(90, 45);
  assert.equal(mission.evaluate().grade, 'A');
  assert.equal(mission.evaluate(), null);
  assert.equal(mission.start('unknown').id, 'sandbox');
  assert.equal(mission.budget, Infinity);
  assert.equal(mission.stats.burnedPct, 0);
  assert.equal(mission.finished, false);
});

test('building alarms have hysteresis and destruction counts toward losing a mission', () => {
  const mission = createMission();
  mission.start('village');
  assert.equal(mission.recordSnapshot(snapshot({ nearbyTemps: [160] })).newAlerts, 1);
  assert.equal(mission.buildings[0].hp, 100);
  assert.equal(mission.recordSnapshot(snapshot({ nearbyTemps: [130] })).newAlerts, 0);
  assert.equal(mission.buildings[0].threatened, true);
  mission.recordSnapshot(snapshot({ nearbyTemps: [119] }));
  assert.equal(mission.buildings[0].threatened, false);
  for (let i = 0; i < 3; i++) {
    mission.recordSnapshot(snapshot({ buildingTemps: [1200, 1200, 1200, 22, 22, 22] }));
  }
  assert.equal(mission.buildings.filter(building => building.destroyed).length, 3);
  assert.equal(mission.evaluate().won, false);
  mission.start('storm');
  mission.recordSnapshot(snapshot({ burnedPct: 36 }));
  assert.equal(mission.evaluate().won, false);
});

test('a dry storm schedules lightning and wind shifts on distinct timers', t => {
  t.mock.method(Math, 'random', () => 0.5);
  const actions = [];
  const directions = [];
  const storm = createStorm({
    onLightning: action => actions.push(action),
    onWindChange: direction => directions.push(direction)
  });
  storm.reset();
  storm.tick(15, 350);
  assert.deepEqual(actions, []);
  storm.tick(1, 350);
  assert.deepEqual(actions, [{ action: 'lightning', gx: 112, gz: 112, radius: 5 }]);
  storm.tick(10, 350);
  assert.deepEqual(directions, [47]);
});

test('one accelerated day wraps its clock and preserves the baseline of weather controls', () => {
  const base = { rh: 30, windSpeed: 26, windDir: 270 };
  const dawn = sampleDayCycle(0, base, 6);
  const noon = sampleDayCycle(DAY_LENGTH_SECONDS / 4, base, 6);
  const dusk = sampleDayCycle(DAY_LENGTH_SECONDS / 2, base, 6);
  const night = sampleDayCycle(DAY_LENGTH_SECONDS * 0.75, base, 6);
  assert.deepEqual([dawn.phase, noon.phase, dusk.phase, night.phase], ['Świt', 'Południe', 'Zmierzch', 'Noc']);
  assert.deepEqual([dawn.time, noon.time, dusk.time, night.time], ['06:00', '12:00', '18:00', '00:00']);
  assert.deepEqual(sampleDayCycle(DAY_LENGTH_SECONDS, base, 6), dawn);
  assert.ok(night.weather.rh > base.rh && noon.weather.rh < base.rh);
  assert.ok(night.weather.windSpeed < base.windSpeed && noon.weather.windSpeed > base.windSpeed);
  assert.ok(noon.weather.burnPeriod > dusk.weather.burnPeriod);
  assert.equal(night.weather.windDir, 270);
  assert.deepEqual(base, { rh: 30, windSpeed: 26, windDir: 270 });
});
