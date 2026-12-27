import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRID_N } from '../../src/config.js';
import { createAarRecorder } from '../../src/game/aar-recorder.js';
import { applyScenarioOverrides, buildScenarioUrl, parseScenarioParams } from '../../src/game/scenario-url.js';
import { MISSIONS } from '../../src/game/scenarios.js';
import { generateWorldData } from '../../src/world/generate.js';
import { createDemScenario, heightMapFromImageData } from '../../src/world/heightmap-import.js';

test('parseScenarioParams validates, clamps and preserves original mission definitions', () => {
  const parsed = parseScenarioParams('?mission=village&seed=4812&wind=99&dir=-30&rh=3&hour=25');
  assert.equal(parsed.id, 'village');
  assert.equal(parsed.hasParams, true);
  assert.deepEqual(parsed.overrides, {
    seed: 4812,
    windSpeed: 60,
    windDir: 330,
    rh: 8,
    startHour: 23
  });

  const before = { ...MISSIONS.village };
  const overridden = applyScenarioOverrides(MISSIONS.village, parsed.overrides);
  assert.equal(overridden.seed, 4812);
  assert.equal(overridden.windSpeed, 60);
  assert.deepEqual(MISSIONS.village, before);

  const fallback = parseScenarioParams('?mission=nonexistent&seed=abc&wind=NaN');
  assert.equal(fallback.id, 'sandbox');
  assert.equal(fallback.hasParams, false);
  assert.deepEqual(fallback.overrides, {});

  const url = buildScenarioUrl('https://example.github.io/fire-simulator/', overridden, {
    windSpeed: 24.4, windDir: 359.7, rh: 18.2
  });
  const roundTrip = new URL(url);
  assert.equal(roundTrip.searchParams.get('mission'), 'village');
  assert.equal(roundTrip.searchParams.get('seed'), '4812');
  assert.equal(roundTrip.searchParams.get('wind'), '24');
  assert.equal(roundTrip.searchParams.get('dir'), '0');
  assert.equal(roundTrip.searchParams.get('rh'), '18');
  assert.equal(roundTrip.searchParams.get('hour'), '23');
  assert.equal(roundTrip.searchParams.get('rain'), null);

  const rainy = parseScenarioParams('?mission=sandbox&rain=140');
  assert.equal(rainy.overrides.rain, 100);
  const rainyUrl = new URL(buildScenarioUrl('https://example.github.io/fire-simulator/', MISSIONS.sandbox, {
    windSpeed: 18, windDir: 90, rh: 28, rain: 45
  }));
  assert.equal(rainyUrl.searchParams.get('rain'), '45');
});

test('heightMapFromImageData handles contrast stretching, water threshold and flat images', () => {
  const width = 4;
  const height = 4;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = x === 0 ? 40 : 40 + x * 60; // range 40..220
      const o = (y * width + x) * 4;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = value;
      rgba[o + 3] = 255;
    }
  }
  const { heightMap, waterMask } = heightMapFromImageData(rgba, width, height);
  assert.equal(heightMap.length, GRID_N * GRID_N);
  assert.equal(waterMask.length, GRID_N * GRID_N);
  assert.equal(waterMask[0], 1);
  assert.ok(Math.abs(heightMap[0] - 0.8) < 1e-6);
  assert.equal(waterMask[GRID_N - 1], 0);
  assert.ok(heightMap[GRID_N - 1] > 40);

  const flat = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < flat.length; i += 4) {
    flat[i] = flat[i + 1] = flat[i + 2] = 128;
    flat[i + 3] = 255;
  }
  const flatResult = heightMapFromImageData(flat, 4, 4);
  assert.equal(flatResult.waterMask[0], 0);
  assert.ok(Math.abs(flatResult.heightMap[0] - flatResult.heightMap.at(-1)) < 1e-6);

  assert.throws(() => heightMapFromImageData(new Uint8ClampedArray(4), 2, 2));
});

test('generateWorldData builds a playable fuel-free-water world from a custom DEM scenario', () => {
  const width = 8;
  const height = 8;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = x < 2 ? 0 : Math.round((x / (width - 1)) * 255);
      const o = (y * width + x) * 4;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  }
  const dem = heightMapFromImageData(rgba, width, height);
  const scenario = createDemScenario(MISSIONS.sandbox, { ...dem, name: 'test-ridge.png' });
  assert.equal(scenario.badge, 'DEM PNG');
  assert.equal(scenario.title, 'Mapa DEM: test-ridge');
  const world = generateWorldData(scenario);
  let waterCells = 0;
  let landFuel = 0;
  let maxSlope = 0;
  for (let i = 0; i < world.heightMap.length; i++) {
    if (world.riverMask[i]) {
      waterCells++;
      assert.equal(world.fuelG[i] + world.fuelU[i] + world.fuelC[i], 0);
    } else if (!world.roadMask[i] && !world.terrainMask[i]) {
      landFuel += world.fuelG[i];
    }
    maxSlope = Math.max(maxSlope, Math.hypot(world.slopeX[i], world.slopeZ[i]));
  }
  assert.ok(waterCells > 0);
  assert.ok(landFuel > 0);
  assert.ok(maxSlope > 0);
});

test('createAarRecorder tracks spread rates, summarizes peaks, decimates frames and resets', () => {
  const recorder = createAarRecorder({ interval: 2, maxFrames: 4 });
  const makeFrame = id => ({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(id) });

  assert.equal(recorder.record(0, { totalPowerMW: 10, burnedHa: 0 }, () => makeFrame(1)), true);
  assert.equal(recorder.record(1, { totalPowerMW: 20, burnedHa: 1 }, () => makeFrame(2)), false);
  assert.equal(recorder.record(2, { totalPowerMW: 50, burnedHa: 2 }, () => makeFrame(3)), true);
  assert.equal(recorder.record(4, { totalPowerMW: 40, burnedHa: 5 }, () => makeFrame(4)), true);
  assert.equal(recorder.record(6, { totalPowerMW: 30, burnedHa: 6 }, () => makeFrame(5)), true);
  assert.equal(recorder.record(8, { totalPowerMW: 25, burnedHa: 7 }, () => makeFrame(6)), true);
  recorder.finalize(10, { totalPowerMW: 15, burnedHa: 8 }, () => makeFrame(7));

  const summary = recorder.summarize();
  assert.ok(summary.samples.length <= 5);
  assert.equal(summary.frames.length, summary.samples.length);
  assert.equal(summary.samples[0].time, 0);
  assert.equal(summary.samples.at(-1).time, 10);
  assert.equal(summary.peakPowerMW, 50);
  assert.ok(summary.peakSpreadRateHaMin >= 60);
  assert.ok(summary.avgSpreadRateHaMin > 0);

  recorder.reset();
  const empty = recorder.summarize();
  assert.equal(empty.samples.length, 0);
  assert.equal(empty.frames.length, 0);
  assert.equal(empty.peakPowerMW, 0);
});
