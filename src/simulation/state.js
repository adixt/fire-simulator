import { T_AMB, clamp } from './physics-utils.js';
import { speciesMoistureFactor } from './fuel-weather.js';
import { RIVER, ROAD, WETLAND } from '../world/terrain-types.js';

export function createState(msg) {
  const { gridN: N, tileSize: TILE, fluidN: FN, worldSize: WORLD, windSpeed, windDir: windDirDeg, rh: relHumidity } = msg;
  const NN = N * N;
  const TN = N / TILE;
  const FNN = FN * FN;
  const CELL = WORLD / N;

  const slopeX = new Float32Array(msg.slopeX);
  const slopeZ = new Float32Array(msg.slopeZ);
  const riverMask = new Uint8Array(msg.riverMask);
  const roadMask = new Uint8Array(msg.roadMask ?? NN);
  const terrainMask = new Uint8Array(msg.terrainMask ?? NN);
  const speciesMap = new Uint8Array(msg.speciesMap);

  const Tg = new Float32Array(NN);
  const Tu = new Float32Array(NN);
  const Tc = new Float32Array(NN);
  const Tg2 = new Float32Array(NN).fill(T_AMB);
  const Tu2 = new Float32Array(NN).fill(T_AMB);
  const Tc2 = new Float32Array(NN).fill(T_AMB);
  const Fg = new Float32Array(NN);
  const Fu = new Float32Array(NN);
  const Fc = new Float32Array(NN);
  const Mg = new Float32Array(NN);
  const Mu = new Float32Array(NN);
  const Mc = new Float32Array(NN);
  const retardant = new Float32Array(NN);
  const charMap = new Float32Array(NN);
  const emberHeat = new Float32Array(NN);
  const trunkHP = new Float32Array(NN);
  const o2Map = new Float32Array(NN);

  const tileActive = new Uint8Array(TN * TN);
  const tileNext = new Uint8Array(TN * TN);

  const vx = new Float32Array(FNN);
  const vz = new Float32Array(FNN);
  const vx0 = new Float32Array(FNN);
  const vz0 = new Float32Array(FNN);
  const wz = new Float32Array(FNN);
  const vort = new Float32Array(FNN);
  const div = new Float32Array(FNN);
  const p = new Float32Array(FNN);

  const baseMoist = clamp(relHumidity / 100, 0.08, 0.95);
  const initFuelG = new Float32Array(msg.fuelG);
  const initFuelU = new Float32Array(msg.fuelU);
  const initFuelC = new Float32Array(msg.fuelC);

  for (let i = 0; i < NN; i++) {
    Tg[i] = T_AMB; Tu[i] = T_AMB; Tc[i] = T_AMB;
    o2Map[i] = 1.0;
    trunkHP[i] = 1.0;
    if (riverMask[i] || terrainMask[i] === WETLAND) {
      Fg[i] = 0; Fu[i] = 0; Fc[i] = 0;
      Mg[i] = 1.0; Mu[i] = 1.0; Mc[i] = 1.0;
    } else if (terrainMask[i]) {
      Fg[i] = 0; Fu[i] = 0; Fc[i] = 0;
    } else {
      Fg[i] = initFuelG[i];
      Fu[i] = initFuelU[i];
      Fc[i] = initFuelC[i];
      // Gatunki: 0=sosna (żywiczna), 1=buk/dąb (wilgotny), 2=martwy świerk (suchy)
      const spM = speciesMoistureFactor(speciesMap[i]);
      Mg[i] = clamp(baseMoist * spM * 0.85, 0.04, 0.92);
      Mu[i] = clamp(baseMoist * spM * 1.05, 0.05, 0.95);
      Mc[i] = clamp(baseMoist * spM * 1.12, 0.05, 0.98);
    }
  }

  // Wstępne pole wiatru
  const rad = windDirDeg * Math.PI / 180;
  const wms = windSpeed / 3.6;
  const ax = Math.sin(rad) * wms;
  const az = -Math.cos(rad) * wms;
  for (let i = 0; i < FNN; i++) {
    vx[i] = ax; vz[i] = az; wz[i] = 0;
  }

  let rngState = (msg.seed >>> 0) || 1337;
  function rand() {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  return {
    N, NN, TILE, TN, FN, FNN, WORLD, CELL,
    slopeX, slopeZ, riverMask, roadMask, terrainMask, speciesMap,
    Tg, Tu, Tc, Tg2, Tu2, Tc2, Fg, Fu, Fc, Mg, Mu, Mc, retardant, charMap, emberHeat, trunkHP, o2Map,
    tileActive, tileNext, vx, vz, vx0, vz0, wz, vort, div, p,
    windSpeed, windDirDeg, relHumidity, burnPeriod: msg.burnPeriod ?? 0,
    rain: clamp(msg.rain ?? 0, 0, 1),
    fuelWeatherElapsed: 0, fuelWeatherBand: 0, rand
  };
}

export function updateEnvironment(state, { windSpeed, windDir, rh, burnPeriod, rain }) {
  if (windSpeed !== undefined) state.windSpeed = windSpeed;
  if (windDir !== undefined) state.windDirDeg = windDir;
  if (rh !== undefined) state.relHumidity = rh;
  if (burnPeriod !== undefined) state.burnPeriod = burnPeriod;
  if (rain !== undefined) state.rain = clamp(rain, 0, 1);
}

export function inspectCell(state, gx, gz) {
  const { N, FN, TILE, TN, Tg, Tu, Tc, Mg, Fg, Fc, emberHeat, vx, vz, wz, tileActive,
    riverMask, roadMask, terrainMask } = state;
  gx = clamp(gx | 0, 0, N - 1);
  gz = clamp(gz | 0, 0, N - 1);
  const i = gz * N + gx;
  const fx = clamp((gx * FN / N) | 0, 0, FN - 1);
  const fz = clamp((gz * FN / N) | 0, 0, FN - 1);
  const fi = fz * FN + fx;
  const tx = (gx / TILE) | 0;
  const tz = (gz / TILE) | 0;
  return {
    tg: Tg[i], tu: Tu[i], tc: Tc[i],
    mg: Mg[i], fg: Fg[i], fc: Fc[i], emberHeat: emberHeat[i],
    terrain: riverMask[i] ? RIVER : roadMask[i] ? ROAD : terrainMask[i],
    vx: vx[fi], vz: vz[fi], wz: wz[fi],
    tx, tz, active: tileActive[tz * TN + tx] === 1
  };
}
