import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleDayCycle } from '../../src/game/day-cycle.js';
import { applyAction } from '../../src/simulation/actions.js';
import { measureBuildingHeat } from '../../src/simulation/building-heat.js';
import { stepFire } from '../../src/simulation/fire.js';
import { stepFuelWeather } from '../../src/simulation/fuel-weather.js';
import { VISIBLE_EMBER_HEAT } from '../../src/simulation/hotspots.js';
import { wakeCellHalo } from '../../src/simulation/physics-utils.js';
import { encodeSnapshot } from '../../src/simulation/snapshot.js';
import { createState, inspectCell, updateEnvironment } from '../../src/simulation/state.js';
import { T_AMB } from '../../src/simulation/temperature.js';

const N = 32;
const CELLS = N * N;
const CENTRE = { gx: 15, gz: 15, radius: 2 };
const INDEX = CENTRE.gz * N + CENTRE.gx;

function flatState() {
  const riverMask = new Uint8Array(CELLS);
  const roadMask = new Uint8Array(CELLS);
  riverMask[INDEX + 1] = 1;
  roadMask[INDEX - 1] = 1;
  const fuel = new Float32Array(CELLS).fill(1);
  fuel[INDEX - 1] = 0;
  return createState({
    gridN: N, tileSize: 8, fluidN: 8, worldSize: 64,
    windSpeed: 18, windDir: 90, rh: 30, seed: 1,
    slopeX: new Float32Array(CELLS), slopeZ: new Float32Array(CELLS),
    riverMask, roadMask, speciesMap: new Uint8Array(CELLS), fuelG: fuel, fuelU: fuel, fuelC: fuel
  });
}

test('ignition wakes nearby tiles, water cools them and river cells keep ambient temperature', () => {
  const state = flatState();
  applyAction(state, { action: 'ignite', ...CENTRE });
  const hot = inspectCell(state, CENTRE.gx, CENTRE.gz);
  assert.ok(hot.tg > 700);
  assert.equal(hot.active, true);
  assert.equal(state.Tg[INDEX + 1], T_AMB);
  applyAction(state, { action: 'water', ...CENTRE });
  const cooled = inspectCell(state, CENTRE.gx, CENTRE.gz);
  assert.ok(cooled.tg < hot.tg / 2);
  assert.ok(cooled.mg > hot.mg);
});

test('retardant blocks normal ignition, and a firebreak removes fuel from all three layers', () => {
  const state = flatState();
  applyAction(state, { action: 'retardant', ...CENTRE });
  applyAction(state, { action: 'ignite', ...CENTRE });
  assert.equal(state.Tg[INDEX], T_AMB);
  applyAction(state, { action: 'lightning', ...CENTRE });
  assert.ok(state.Tc[INDEX] > T_AMB);
  state.emberHeat[INDEX] = 200;
  state.Tu[INDEX] = 400;
  state.Tc[INDEX] = 500;
  applyAction(state, { action: 'firebreak', ...CENTRE });
  assert.equal(state.Tg[INDEX], 90);
  assert.equal(state.Tu[INDEX], 90);
  assert.equal(state.Tc[INDEX], 90);
  assert.ok(state.emberHeat[INDEX] < 40);
  assert.ok([state.Fg, state.Fu, state.Fc].every(layer => layer[INDEX] === 0));
});

test('snapshot encodes heat and excludes roads and rivers from burned land', () => {
  const state = flatState();
  state.Tg[INDEX] = T_AMB + 1000;
  state.charMap[INDEX - 1] = state.charMap[INDEX] = state.charMap[INDEX + 1] = 1;
  const buffers = {
    stateBuf: new ArrayBuffer(CELLS * 4), crownBuf: new ArrayBuffer(CELLS * 4),
    windBuf: new ArrayBuffer(8 * 8 * 4), tileBuf: new ArrayBuffer(4 * 4)
  };
  const burned = encodeSnapshot(state, buffers);
  const ground = new Uint8Array(buffers.stateBuf);
  assert.equal(ground[INDEX * 4], 255);
  assert.equal(ground[INDEX * 4 + 1], 255);
  assert.equal(burned.burnedHa, 4 / 10_000);
  assert.equal(burned.burnedPct, 1 / (CELLS - 2) * 100);
});

test('heat near a building can trigger a warning while its centre is cool', () => {
  const state = flatState();
  state.Tg[INDEX + 3] = 450;
  state.Tg[INDEX + 7] = 900;
  const { buildingTemps, nearbyTemps } = measureBuildingHeat(state, [INDEX]);
  assert.deepEqual([...buildingTemps], [T_AMB]);
  assert.deepEqual([...nearbyTemps], [450]);
});

test('night moisture and noon drying reach cold fuel without waking sleeping tiles', () => {
  const night = flatState();
  const noon = flatState();
  const wetBefore = night.Mg[INDEX];
  const base = { rh: 30, windSpeed: 18, windDir: 90 };
  updateEnvironment(night, sampleDayCycle(0, base, 0).weather);
  updateEnvironment(noon, sampleDayCycle(0, base, 12).weather);
  for (let i = 0; i < 16; i++) {
    stepFuelWeather(night, 0.125);
    stepFuelWeather(noon, 0.125);
  }
  assert.ok(night.Mg[INDEX] > wetBefore);
  assert.ok(noon.Mg[INDEX] < wetBefore);
  assert.ok(night.Mg[0] > noon.Mg[0]);
  assert.equal(night.Mg[INDEX + 1], 1);
  assert.ok(night.tileActive.every(value => value === 0));
});

test('the noon burn period increases combustion for the same fuel and wind', () => {
  const ordinary = flatState();
  const noon = flatState();
  updateEnvironment(noon, { burnPeriod: 1 });
  for (const state of [ordinary, noon]) {
    applyAction(state, { action: 'ignite', ...CENTRE });
  }
  const ordinaryPower = stepFire(ordinary, 0.1).totalPowerMW;
  assert.ok(ordinaryPower > 0);
  assert.ok(stepFire(noon, 0.1).totalPowerMW > ordinaryPower);
});

test('aircraft water mostly evaporates in hot cells but reaches cold flanks and ground hoses stay effective', () => {
  const core = flatState();
  const flank = flatState();
  const hose = flatState();
  for (const state of [core, hose]) {
    state.Tg.fill(850);
    state.emberHeat[INDEX] = 300;
  }
  const airAction = { action: 'water', source: 'aircraft', ...CENTRE };
  const vapor = applyAction(core, airAction);
  const spray = applyAction(flank, airAction);
  applyAction(hose, { action: 'water', ...CENTRE });
  assert.ok(vapor.fraction > 0.7);
  assert.ok(Math.abs(vapor.gx - CENTRE.gx) < 1);
  assert.equal(spray.fraction, 0);
  assert.ok(flank.Mg[INDEX] > core.Mg[INDEX]);
  assert.ok(hose.Tg[INDEX] < core.Tg[INDEX] / 2);
  assert.ok(core.emberHeat[INDEX] > 0);
  assert.equal(hose.emberHeat[INDEX], 0);

  const heli = flatState();
  heli.Tg.fill(850);
  const heliVapor = applyAction(heli, { action: 'water', source: 'helicopter', ...CENTRE });
  assert.ok(heliVapor.fraction > 0 && heliVapor.fraction < vapor.fraction);
  assert.ok(heli.Tg[INDEX] < core.Tg[INDEX]);
});

test('burned trunks retain hidden heat, rekindle on wind return and can be mopped up with water', () => {
  const exposed = flatState();
  exposed.Tu[INDEX] = 750;
  exposed.Mu[INDEX] = 0;
  wakeCellHalo(exposed, CENTRE.gx, CENTRE.gz, 0);
  for (let i = 0; i < 42; i++) stepFire(exposed, 0.05);
  assert.ok(exposed.emberHeat[INDEX] >= VISIBLE_EMBER_HEAT);

  const mopped = flatState();
  mopped.emberHeat[INDEX] = exposed.emberHeat[INDEX];
  for (const state of [exposed, mopped]) {
    state.windSpeed = 8;
    state.Tg.fill(T_AMB);
    state.Tu.fill(T_AMB);
    state.Tc.fill(T_AMB);
    state.Mg[INDEX] = 0.12;
    wakeCellHalo(state, CENTRE.gx, CENTRE.gz, 0);
  }
  applyAction(mopped, { action: 'water', strength: 0.85, ...CENTRE });
  for (let i = 0; i < 24; i++) {
    assert.equal(stepFire(exposed, 0.125).rekindled, 0);
    stepFire(mopped, 0.125);
  }

  const buffers = {
    stateBuf: new ArrayBuffer(CELLS * 4), crownBuf: new ArrayBuffer(CELLS * 4),
    windBuf: new ArrayBuffer(8 * 8 * 4), tileBuf: new ArrayBuffer(4 * 4)
  };
  const stats = encodeSnapshot(exposed, buffers);
  const offset = INDEX * 4;
  assert.ok(stats.hotspots > 0);
  assert.equal(new Uint8Array(buffers.stateBuf)[offset], 0);
  const crown = new Uint8Array(buffers.crownBuf);
  assert.equal(crown[offset], 0);
  assert.ok(crown[offset + 2] > 0);

  for (const state of [exposed, mopped]) {
    updateEnvironment(state, { windSpeed: 35 });
    state.vx.fill(10);
  }
  assert.ok(stepFire(exposed, 0.125).rekindled > 0);
  assert.ok(exposed.Tg[INDEX] >= 350);
  assert.equal(stepFire(mopped, 0.125).rekindled, 0);
  assert.equal(mopped.emberHeat[INDEX], 0);
});

test('rain wets fuel, cools fire, dampens embers, backburn burns surface only, and extinguishAll resets heat', () => {
  const dry = flatState();
  const rainy = flatState();
  updateEnvironment(rainy, { rain: 0.9 });
  for (let i = 0; i < 16; i++) {
    stepFuelWeather(dry, 0.125);
    stepFuelWeather(rainy, 0.125);
  }
  assert.ok(rainy.Mg[INDEX] > dry.Mg[INDEX]);
  assert.ok(rainy.Mc[INDEX] > dry.Mc[INDEX]);

  const dryFire = flatState();
  const rainyFire = flatState();
  updateEnvironment(rainyFire, { rain: 1.0 });
  for (const state of [dryFire, rainyFire]) {
    state.Tg[INDEX] = 720;
    state.Tu[INDEX] = 480;
    state.Tc[INDEX] = 420;
    state.emberHeat[INDEX] = 200;
    wakeCellHalo(state, CENTRE.gx, CENTRE.gz, 0);
  }
  stepFire(dryFire, 0.2);
  stepFire(rainyFire, 0.2);
  assert.ok(rainyFire.Tg[INDEX] < dryFire.Tg[INDEX]);
  assert.ok(rainyFire.emberHeat[INDEX] < dryFire.emberHeat[INDEX]);

  const backburnState = flatState();
  applyAction(backburnState, { action: 'backburn', gx: CENTRE.gx, gz: CENTRE.gz, radius: 3 });
  assert.ok(backburnState.Tg[INDEX] > 400);
  assert.equal(backburnState.Tc[INDEX], T_AMB);
  applyAction(backburnState, { action: 'extinguishAll' });
  assert.equal(backburnState.Tg[INDEX], T_AMB);
  assert.equal(backburnState.emberHeat[INDEX], 0);
  assert.ok(backburnState.tileActive.every(value => value === 0));
});
