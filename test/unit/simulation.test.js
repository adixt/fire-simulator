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

test('firebreaks and retardant barriers contain wildfire without thermal waves crossing bare ground', () => {
  const makeState = (fuelArr, windSpeed, rh = 18) => createState({
    gridN: N, tileSize: 8, fluidN: 8, worldSize: 64,
    windSpeed, windDir: 90, rh, seed: 2,
    slopeX: new Float32Array(CELLS), slopeZ: new Float32Array(CELLS),
    riverMask: new Uint8Array(CELLS), roadMask: new Uint8Array(CELLS), speciesMap: new Uint8Array(CELLS),
    fuelG: fuelArr, fuelU: fuelArr, fuelC: fuelArr
  });

  // 1. Isolated 5x5 fuel patch on bare ground must burn out without heating distant bare cells
  const patchFuel = new Float32Array(CELLS);
  for (let gz = 14; gz <= 18; gz++) {
    for (let gx = 14; gx <= 18; gx++) {
      patchFuel[gz * N + gx] = 1;
    }
  }
  const patchState = makeState(patchFuel, 24, 15);
  applyAction(patchState, { action: 'ignite', gx: 16, gz: 16, radius: 2 });
  let lastPatch = null;
  for (let i = 0; i < 240; i++) lastPatch = stepFire(patchState, 0.1);
  for (let gz = 0; gz < N; gz++) {
    for (let gx = 0; gx < N; gx++) {
      if (gx <= 10 || gx >= 22 || gz <= 10 || gz >= 22) {
        assert.ok(patchState.Tg[gz * N + gx] < 40, `bare cell (${gx},${gz}) overheated: ${patchState.Tg[gz * N + gx]}`);
      }
    }
  }
  assert.ok(lastPatch.totalPowerMW < 0.5, `expected isolated patch to die out, got ${lastPatch.totalPowerMW} MW`);

  // 2. Closed bulldozer firebreak ring contains wildfire
  const fbState = makeState(new Float32Array(CELLS).fill(1), 20, 18);
  for (let k = 11; k <= 21; k++) {
    applyAction(fbState, { action: 'firebreak', gx: k, gz: 11, radius: 2 });
    applyAction(fbState, { action: 'firebreak', gx: k, gz: 21, radius: 2 });
    applyAction(fbState, { action: 'firebreak', gx: 11, gz: k, radius: 2 });
    applyAction(fbState, { action: 'firebreak', gx: 21, gz: k, radius: 2 });
  }
  applyAction(fbState, { action: 'ignite', gx: 16, gz: 16, radius: 2 });
  for (let i = 0; i < 300; i++) stepFire(fbState, 0.1);
  for (let gz = 0; gz < N; gz++) {
    for (let gx = 0; gx < N; gx++) {
      if (gx <= 8 || gx >= 24 || gz <= 8 || gz >= 24) {
        const idx = gz * N + gx;
        assert.equal(fbState.charMap[idx], 0, `firebreak breached at (${gx},${gz})`);
        assert.ok(fbState.Tg[idx] < 50, `outside firebreak overheated at (${gx},${gz}): ${fbState.Tg[idx]}`);
      }
    }
  }

  // 3. Closed retardant ring contains wildfire
  const retState = makeState(new Float32Array(CELLS).fill(1), 20, 18);
  for (let k = 10; k <= 22; k++) {
    applyAction(retState, { action: 'retardant', gx: k, gz: 10, radius: 2 });
    applyAction(retState, { action: 'retardant', gx: k, gz: 22, radius: 2 });
    applyAction(retState, { action: 'retardant', gx: 10, gz: k, radius: 2 });
    applyAction(retState, { action: 'retardant', gx: 22, gz: k, radius: 2 });
  }
  applyAction(retState, { action: 'ignite', gx: 16, gz: 16, radius: 2 });
  for (let i = 0; i < 300; i++) stepFire(retState, 0.1);
  for (let gz = 0; gz < N; gz++) {
    for (let gx = 0; gx < N; gx++) {
      if (gx <= 7 || gx >= 25 || gz <= 7 || gz >= 25) {
        const idx = gz * N + gx;
        assert.equal(retState.charMap[idx], 0, `retardant breached at (${gx},${gz})`);
        assert.ok(retState.Tg[idx] < 50, `outside retardant overheated at (${gx},${gz}): ${retState.Tg[idx]}`);
      }
    }
  }

  // 4. Ember and treefall spotting respect bare ground, retardant, and wet fuel
  const spot = flatState();
  applyAction(spot, { action: 'firebreak', gx: 6, gz: 6, radius: 1 });
  applyAction(spot, { action: 'ignite', source: 'ember', gx: 6, gz: 6, radius: 1, strength: 0.7 });
  assert.equal(spot.Tg[6 * N + 6], T_AMB);

  applyAction(spot, { action: 'retardant', gx: 10, gz: 6, radius: 1 });
  applyAction(spot, { action: 'ignite', source: 'ember', gx: 10, gz: 6, radius: 1, strength: 0.7 });
  assert.equal(spot.Tg[6 * N + 10], T_AMB);

  spot.Mg[6 * N + 14] = 0.45;
  applyAction(spot, { action: 'ignite', source: 'treefall', gx: 14, gz: 6, radius: 1, strength: 0.65 });
  assert.equal(spot.Tg[6 * N + 14], T_AMB);

  spot.Mg[6 * N + 20] = 0.1;
  applyAction(spot, { action: 'ignite', source: 'ember', gx: 20, gz: 6, radius: 1, strength: 0.7 });
  assert.ok(spot.Tg[6 * N + 20] > 300);
});

test('snapshot separates active fire cells and rekindle risk from harmless cooling ash', () => {
  const state = flatState();
  state.Tg[INDEX] = 120;
  state.emberHeat[INDEX] = 240;
  state.Fg.fill(0);
  state.windSpeed = 28;
  const buffers = {
    stateBuf: new ArrayBuffer(CELLS * 4), crownBuf: new ArrayBuffer(CELLS * 4),
    windBuf: new ArrayBuffer(8 * 8 * 4), tileBuf: new ArrayBuffer(4 * 4)
  };
  let stats = encodeSnapshot(state, buffers);
  assert.equal(stats.hotspots, 1);
  assert.equal(stats.activeFireCells, 0);
  assert.equal(stats.rekindleRisk, 0);

  state.Fg[INDEX + 1] = 0.8;
  state.Mg[INDEX] = 0.1;
  state.retardant[INDEX] = 0;
  stats = encodeSnapshot(state, buffers);
  assert.equal(stats.rekindleRisk, 1);

  state.windSpeed = 18;
  stats = encodeSnapshot(state, buffers);
  assert.equal(stats.rekindleRisk, 0);

  state.Tg[INDEX] = 260;
  stats = encodeSnapshot(state, buffers);
  assert.equal(stats.activeFireCells, 1);
});

test('hotspot action seeds ember heat, char, and dried fuel while skipping river cells', () => {
  const state = flatState();
  const fuBefore = state.Fu[INDEX];
  const mgBefore = state.Mg[INDEX];
  applyAction(state, { action: 'hotspot', gx: CENTRE.gx, gz: CENTRE.gz, radius: 2, heat: 360 });
  assert.ok(state.emberHeat[INDEX] > 300);
  assert.ok(state.charMap[INDEX] > 0.6);
  assert.ok(state.Fu[INDEX] < fuBefore * 0.5);
  assert.ok(state.Mg[INDEX] <= Math.min(mgBefore, 0.14) + 1e-6);
  assert.equal(state.emberHeat[INDEX + 1], 0);
  assert.equal(state.charMap[INDEX + 1], 0);
});
