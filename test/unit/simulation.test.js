import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/simulation/actions.js';
import { measureBuildingHeat } from '../../src/simulation/building-heat.js';
import { encodeSnapshot } from '../../src/simulation/snapshot.js';
import { createState, inspectCell } from '../../src/simulation/state.js';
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
  applyAction(state, { action: 'firebreak', ...CENTRE });
  assert.equal(state.Tg[INDEX], 90);
  assert.ok([state.Fg, state.Fu, state.Fc].every(layer => layer[INDEX] < 0.13));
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
