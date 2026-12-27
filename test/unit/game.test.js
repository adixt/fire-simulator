import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HALF_WORLD } from '../../src/config.js';
import { createDropRoute, isAirDropTool } from '../../src/game/air-drop.js';
import { DAY_LENGTH_SECONDS, sampleDayCycle, sampleStaticDay } from '../../src/game/day-cycle.js';
import { createMission } from '../../src/game/mission.js';
import { formatRecordBadge, loadProgress, recordMissionResult } from '../../src/game/progress.js';
import { createRandomMission } from '../../src/game/scenarios.js';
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

test('ground orders commit the planned cost without applying actions immediately', () => {
  const requests = [];
  const charges = [];
  const inspections = [];
  const dispatches = [];
  const plan = { path: [start, end], cost: 76 };
  const tools = createTools({
    spend: cost => { charges.push(cost); return true; },
    queue: request => requests.push(request),
    inspect: (...coordinates) => inspections.push(coordinates),
    groundFleet: {
      prepare: tool => tool === 'firebreak' ? plan : { error: 'Droga odcięta' },
      dispatch: (...args) => dispatches.push(args)
    },
    showToast: () => {}
  });
  const point = { ...start, y: 12 };
  const { gx, gz } = worldToGrid(point.x, point.z);
  tools.use('inspect', point, false);
  tools.use('ignite', point, true);
  tools.groundOrder('firebreak', [start, end]);
  tools.groundOrder('truck', [start, end]);
  assert.deepEqual(inspections, [[gx, gz]]);
  assert.deepEqual(charges, [76]);
  assert.deepEqual(dispatches, [['firebreak', plan]]);
  assert.deepEqual(requests.map(({ action }) => action), ['ignite']);
  assert.ok(requests.every(action => action.gx === gx && action.gz === gz));
});

test('mission time, regeneration, grade and reset are independent of render speed', () => {
  const mission = createMission();
  mission.start('village');
  assert.equal(mission.spend(120), true);
  mission.advance(90, 45);
  assert.equal(mission.elapsed, 90);
  assert.equal(mission.budget, 2340);
  assert.equal(mission.evaluate(), null);
  mission.recordSnapshot(snapshot({ burnedPct: 20 }));
  mission.advance(90, 45);
  assert.equal(mission.evaluate().grade, 'A');
  assert.equal(mission.evaluate(), null);

  const slowRender = createMission();
  slowRender.start('village');
  slowRender.spend(120);
  slowRender.advance(90, 90);
  assert.equal(slowRender.budget, 2340);

  assert.equal(mission.start('unknown').id, 'sandbox');
  assert.equal(mission.budget, Infinity);
  assert.equal(mission.stats.burnedPct, 0);
  assert.equal(mission.finished, false);
});

test('building damage scales with snapshot dt, early containment wins non-storm campaigns and grades follow scenario thresholds', () => {
  const fine = createMission();
  fine.start('village');
  for (let i = 0; i < 10; i++) {
    fine.recordSnapshot({ ...snapshot({ buildingTemps: [600, 22, 22, 22, 22, 22] }), dt: 0.1 });
  }
  const coarse = createMission();
  coarse.start('village');
  coarse.recordSnapshot({ ...snapshot({ buildingTemps: [600, 22, 22, 22, 22, 22] }), dt: 1.0 });
  assert.ok(Math.abs(fine.buildings[0].hp - coarse.buildings[0].hp) < 1e-9);
  assert.ok(fine.buildings[0].hp < 100 && fine.buildings[0].hp > 0);
  coarse.recordSnapshot({ ...snapshot({ buildingTemps: [12000, 22, 22, 22, 22, 22] }), dt: 1.0 });
  assert.equal(coarse.buildings[0].hp, 0);
  assert.equal(coarse.buildings[0].destroyed, true);

  const early = createMission();
  early.start('village');
  early.recordSnapshot({ stats: { burnedPct: 5, burnedHa: 1, totalPowerMW: 20, activeTiles: 2, hotspots: 0, physicsMs: 2 } });
  early.advance(16, 16);
  early.recordSnapshot({ stats: { burnedPct: 5, burnedHa: 1, totalPowerMW: 0, activeTiles: 0, hotspots: 0, physicsMs: 2 } });
  early.advance(3, 3);
  assert.equal(early.evaluate(), null);
  early.advance(1, 1);
  const earlyResult = early.evaluate();
  assert.equal(earlyResult.won, true);
  assert.match(earlyResult.reason, /całkowicie ugaszony/);

  const storm = createMission();
  storm.start('storm');
  storm.recordSnapshot({ stats: { burnedPct: 20, burnedHa: 4, totalPowerMW: 20, activeTiles: 2, hotspots: 0, physicsMs: 2 } });
  storm.advance(20, 20);
  storm.recordSnapshot({ stats: { burnedPct: 20, burnedHa: 4, totalPowerMW: 0, activeTiles: 0, hotspots: 0, physicsMs: 2 } });
  storm.advance(10, 10);
  assert.equal(storm.evaluate(), null);
  storm.advance(180, 180);
  assert.equal(storm.evaluate().grade, 'A');

  const canyon = createMission();
  canyon.start('canyon');
  canyon.recordSnapshot(snapshot({ burnedPct: 20, buildingTemps: [22, 22, 22] }));
  canyon.advance(180, 180);
  assert.equal(canyon.evaluate().grade, 'S');
});

test('helicopter tool charges balanced 75 point cost', () => {
  const mission = createMission();
  mission.start('village');
  const dispatches = [];
  const tools = createTools({
    spend: mission.spend,
    canDispatchHelicopter: () => true,
    dispatchHelicopter: pt => dispatches.push(pt),
    showToast: () => {}
  });
  tools.use('heli', start, false);
  assert.equal(dispatches.length, 1);
  assert.equal(mission.budget, 1125);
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

test('static daytime keeps bright daylight and unmodified baseline weather', () => {
  const base = { rh: 30, windSpeed: 26, windDir: 270 };
  const day = sampleStaticDay(base);
  assert.equal(day.time, '10:00');
  assert.equal(day.phase, 'Stały dzień');
  assert.equal(day.daylight, 1);
  assert.equal(day.twilight, 0);
  assert.deepEqual(day.weather, { windSpeed: 26, windDir: 270, rh: 30, burnPeriod: 0 });
  assert.deepEqual(base, { rh: 30, windSpeed: 26, windDir: 270 });
});

test('storm exposes predictive wind-shift and lightning forecast before events trigger', t => {
  t.mock.method(Math, 'random', () => 0.5);
  const shifts = [];
  const storm = createStorm({
    onLightning: () => {},
    onWindChange: dir => shifts.push(dir)
  });
  storm.reset();
  assert.equal(storm.getForecast().nextWindDir, null);
  storm.tick(6, 350);
  const forecast = storm.getForecast();
  assert.equal(forecast.nextWindDir, 47);
  assert.equal(forecast.windShiftIn, 20);
  assert.equal(forecast.lightningIn, 10);
  assert.deepEqual(shifts, []);
  storm.tick(20, 350);
  assert.deepEqual(shifts, [47]);
  assert.equal(storm.getForecast().nextWindDir, null);
});

test('ignite tool uses paid controlled backburn in campaigns while remaining free in sandbox', () => {
  const mission = createMission();
  mission.start('village');
  const actions = [];
  const campaignTools = createTools({
    spend: mission.spend,
    queue: req => actions.push(req),
    isCampaign: () => true,
    showToast: () => {}
  });
  campaignTools.use('ignite', start, false);
  campaignTools.use('ignite', end, true);
  assert.equal(mission.budget, 1200 - 15 - 8);
  assert.ok(actions.every(a => a.action === 'backburn' && a.radius === 3));

  actions.length = 0;
  const sandboxTools = createTools({
    spend: () => { throw new Error('sandbox ignite must be free'); },
    queue: req => actions.push(req),
    isCampaign: () => false,
    showToast: () => {}
  });
  sandboxTools.use('ignite', start, false);
  assert.equal(actions[0].action, 'ignite');
  assert.equal(actions[0].radius, 5);
});

test('early containment win ignores harmless cooling ash but waits while rekindleRisk or activeFireCells remain', () => {
  const mission = createMission();
  mission.start('village');
  mission.recordSnapshot({
    stats: { burnedPct: 8, burnedHa: 1.5, totalPowerMW: 15, activeFireCells: 12, rekindleRisk: 0, activeTiles: 2, hotspots: 5, physicsMs: 2 }
  });
  mission.advance(16, 16);

  mission.recordSnapshot({
    stats: { burnedPct: 8, burnedHa: 1.5, totalPowerMW: 0, activeFireCells: 0, rekindleRisk: 3, activeTiles: 2, hotspots: 50, physicsMs: 2 }
  });
  mission.advance(5, 5);
  assert.equal(mission.evaluate(), null);

  mission.recordSnapshot({
    stats: { burnedPct: 8, burnedHa: 1.5, totalPowerMW: 0, activeFireCells: 0, rekindleRisk: 0, activeTiles: 4, hotspots: 120, physicsMs: 2 }
  });
  mission.advance(4, 4);
  const result = mission.evaluate();
  assert.equal(result.won, true);
  assert.match(result.reason, /całkowicie ugaszony/);
});

test('mission progress persists best grade and tie-breaks by burned area in storage', () => {
  const store = new Map();
  const mockStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value)
  };
  assert.deepEqual(loadProgress(mockStorage), {});
  assert.equal(recordMissionResult('sandbox', { won: true, grade: 'S', burned: 1 }, 30, mockStorage).improved, false);
  assert.equal(recordMissionResult('village', { won: false, grade: 'F', burned: 40 }, 90, mockStorage).improved, false);

  const first = recordMissionResult('village', { won: true, grade: 'B', burned: 32.4, survived: 5, total: 6 }, 180, mockStorage);
  assert.equal(first.improved, true);
  assert.equal(formatRecordBadge(first.record), '🏆 B • 32.4%');

  const worse = recordMissionResult('village', { won: true, grade: 'C', burned: 45, survived: 4, total: 6 }, 180, mockStorage);
  assert.equal(worse.improved, false);
  assert.equal(worse.record.grade, 'B');

  const betterGrade = recordMissionResult('village', { won: true, grade: 'A', burned: 25.2, survived: 6, total: 6 }, 180, mockStorage);
  assert.equal(betterGrade.improved, true);

  const tieBreak = recordMissionResult('village', { won: true, grade: 'A', burned: 21.0, survived: 6, total: 6 }, 180, mockStorage);
  assert.equal(tieBreak.improved, true);
  assert.equal(loadProgress(mockStorage).village.burned, 21.0);
});

test('storm supports wind-shift-only mode without lightning and createRandomMission builds repeatable challenges', t => {
  t.mock.method(Math, 'random', () => 0.5);
  const strikes = [];
  const shifts = [];
  const windOnly = createStorm({
    onLightning: action => strikes.push(action),
    onWindChange: dir => shifts.push(dir)
  });
  windOnly.reset();
  windOnly.tick(30, 100, { lightning: false, windShifts: true });
  assert.deepEqual(strikes, []);
  assert.equal(shifts.length, 1);

  const a = createRandomMission(777);
  const b = createRandomMission(777);
  assert.deepEqual(a, b);
  assert.equal(a.id, 'random');
  assert.equal(a.duration, 180);
  assert.ok(a.initialFires.length >= 1 && a.initialFires.length <= 2);
});
