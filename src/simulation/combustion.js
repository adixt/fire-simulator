import { T_AMB, clamp } from './physics-utils.js';
import { advanceHotspot, canRekindle } from './hotspots.js';

export const GROUND_LAYER = {
  heatScale: 0.82,
  evapTemp: 85,
  evapRate: 0.0042,
  evapCooling: 240,
  ignTemp: 250,
  moistMax: 0.18,
  rateOffset: 240,
  rateDiv: 520,
  rateMin: 0.08,
  rateMax: 1.5,
  flamingTemp: 0,
  flamingLow: 1.0,
  burnRate: 0.24,
  heatYield: 3200,
  o2Use: 0.85,
  charFactor: 1.9,
  coolBase: 0.22,
  coolWind: 0.008,
  maxTemp: 1080
};

export const UNDERSTORY_LAYER = {
  heatScale: 0.68,
  evapTemp: 92,
  evapRate: 0.0034,
  evapCooling: 260,
  ignTemp: 290,
  moistMax: 0.16,
  rateOffset: 270,
  rateDiv: 560,
  rateMin: 0.06,
  rateMax: 1.4,
  flamingTemp: 360,
  flamingLow: 0.35,
  burnRate: 0.14,
  heatYield: 3650,
  o2Use: 0.7,
  charFactor: 1.4,
  coolBase: 0.16,
  coolWind: 0,
  maxTemp: 1120
};

export const CROWN_LAYER = {
  heatScale: 0.72,
  evapTemp: 96,
  evapRate: 0.0038,
  evapCooling: 250,
  ignTemp: 325,
  moistMax: 0.15,
  rateOffset: 305,
  rateDiv: 560,
  rateMin: 0.1,
  rateMax: 1.65,
  flamingTemp: 0,
  flamingLow: 1.0,
  burnRate: 0.21,
  heatYield: 4100,
  o2Use: 0.6,
  charFactor: 1.2,
  coolBase: 0.19,
  coolWind: 0.01,
  maxTemp: 1160
};

function stepFuelLayer(temp, fuelArr, moistArr, charArr, i, heatIn, dt, o2, retBlock, resinBoost, burnMultiplier, windMag, layer, out) {
  let t = temp + heatIn * dt * layer.heatScale;
  if (t > layer.evapTemp && moistArr[i] > 0) {
    const evap = Math.min(moistArr[i], (t - layer.evapTemp) * layer.evapRate * dt);
    moistArr[i] -= evap;
    t -= evap * layer.evapCooling;
  }

  let burn = 0;
  let qComb = 0;
  if (t > layer.ignTemp && fuelArr[i] > 0.005 && moistArr[i] < layer.moistMax) {
    const flaming = layer.flamingTemp > 0 && t <= layer.flamingTemp ? layer.flamingLow : 1.0;
    const rate = clamp((t - layer.rateOffset) / layer.rateDiv, layer.rateMin, layer.rateMax)
      * fuelArr[i] * o2 * retBlock * resinBoost * flaming;
    burn = Math.min(fuelArr[i], rate * layer.burnRate * burnMultiplier * dt);
    fuelArr[i] -= burn;
    qComb = burn * layer.heatYield;
    t += qComb;
    o2 -= burn * layer.o2Use;
    charArr[i] = Math.min(1.0, charArr[i] + burn * layer.charFactor);
  }

  t -= (t - T_AMB) * (layer.coolBase + windMag * layer.coolWind) * dt;
  out.temp = clamp(t, T_AMB, layer.maxTemp);
  out.burn = burn;
  out.heat = qComb;
  out.o2 = o2;
}

export function stepCell(state, i, gx, gz, fi, dt, burnMultiplier, events, scratch) {
  const { N, windSpeed, vx, vz, wz, rand, Tg, Tu, Tc, Tg2, Tu2, Tc2, slopeX, slopeZ,
    retardant, speciesMap, o2Map, Mg, Mu, Mc, Fg, Fu, Fc, charMap, trunkHP, emberHeat } = state;

  const wvx = vx[fi];
  const wvz = vz[fi];
  const wwz = wz[fi];
  const windMag = Math.hypot(wvx, wvz);

  let tg = Tg[i];
  let tu = Tu[i];
  let tc = Tc[i];
  const sx = slopeX[i];
  const sz = slopeZ[i];

  let heatInG = 0;
  let heatInU = 0;
  let heatInC = 0;
  const nOffsets = scratch.nOffsets;
  const ndx = scratch.ndx;
  const ndz = scratch.ndz;

  for (let k = 0; k < 4; k++) {
    const ni = i + nOffsets[k];
    const dirX = -ndx[k];
    const dirZ = -ndz[k];
    const windAlign = Math.max(0, wvx * dirX + wvz * dirZ);
    const slopeAlign = Math.max(0, sx * dirX + sz * dirZ);

    const nTg = Tg[ni];
    if (nTg > tg) {
      const radG = nTg > 260 ? Math.pow((nTg - 220) * 0.0014, 3.2) * 185 : 0;
      heatInG += ((nTg - tg) * 0.28 + radG) * (1.0 + windAlign * 0.24 + slopeAlign * 3.1);
    }
    const nTu = Tu[ni];
    if (nTu > tu) {
      const radU = nTu > 280 ? Math.pow((nTu - 240) * 0.0014, 3.2) * 160 : 0;
      heatInU += ((nTu - tu) * 0.22 + radU) * (1.0 + windAlign * 0.22 + slopeAlign * 2.4);
    }
    const nTc = Tc[ni];
    if (nTc > tc) {
      const radC = nTc > 300 ? Math.pow((nTc - 260) * 0.0014, 3.2) * 230 : 0;
      heatInC += ((nTc - tc) * 0.26 + radC) * (1.0 + windAlign * 0.34 + slopeAlign * 2.1);
    }
  }

  const convUp = 1.0 + wwz * 0.14;
  if (tg > tu) heatInU += (tg - tu) * 0.42 * convUp;
  if (tu > tc) heatInC += (tu - tc) * 0.36 * convUp;
  if (tc > tu) heatInU += (tc - tu) * 0.12;

  const retBlock = 1.0 - retardant[i] * 0.88;
  const sp = speciesMap[i];
  const resinBoost = sp === 0 ? 1.25 : (sp === 2 ? 1.42 : 0.84);
  const layerOut = scratch.layer;

  const rain = clamp(state.rain ?? 0, 0, 1);
  if (rain > 0) {
    Mg[i] = Math.min(1.0, Mg[i] + rain * 0.08 * dt);
    Mu[i] = Math.min(1.0, Mu[i] + rain * 0.055 * dt);
    Mc[i] = Math.min(1.0, Mc[i] + rain * 0.055 * dt);
    tg = Math.max(T_AMB, tg - rain * 55 * dt);
    tu = Math.max(T_AMB, tu - rain * 45 * dt);
    tc = Math.max(T_AMB, tc - rain * 48 * dt);
  }

  let o2 = clamp(o2Map[i] + (1.0 - o2Map[i]) * (0.45 + windMag * 0.12) * dt, 0.18, 1.0);

  stepFuelLayer(tg, Fg, Mg, charMap, i, heatInG, dt, o2, retBlock, resinBoost, burnMultiplier, windMag, GROUND_LAYER, layerOut);
  tg = layerOut.temp;
  const qCombG = layerOut.heat;
  o2 = layerOut.o2;

  stepFuelLayer(tu, Fu, Mu, charMap, i, heatInU, dt, o2, retBlock, resinBoost, burnMultiplier, windMag, UNDERSTORY_LAYER, layerOut);
  tu = layerOut.temp;
  const trunkBurn = layerOut.burn;
  const qCombU = layerOut.heat;
  o2 = layerOut.o2;

  if (trunkBurn > 0 && trunkHP[i] > 0) {
    trunkHP[i] -= trunkBurn * 1.35;
    if (trunkHP[i] <= 0 && events.fallingEvents.length < 18) {
      trunkHP[i] = -1;
      events.fallingEvents.push({ gx, gz, vx: wvx + sx * 4, vz: wvz + sz * 4 });
    }
  }

  stepFuelLayer(tc, Fc, Mc, charMap, i, heatInC, dt, o2, retBlock, resinBoost, burnMultiplier, windMag, CROWN_LAYER, layerOut);
  tc = layerOut.temp;
  const crownBurn = layerOut.burn;
  const qCombC = layerOut.heat;
  o2 = layerOut.o2;

  if (crownBurn > 0 && tc > 520 && wwz > 5.0 && events.spottingEvents.length < 14
    && rand() < 0.0038 * dt * (1 + windMag * 0.15) * (1 - rain * 0.92)) {
    events.spottingEvents.push({
      gx, gz,
      vx: wvx * (0.95 + rand() * 0.55) + (rand() - 0.5) * 3.0,
      vy: 7.0 + wwz * (0.55 + rand() * 0.45),
      vz: wvz * (0.95 + rand() * 0.55) + (rand() - 0.5) * 3.0,
      temp: tc
    });
  }

  let powerMW = (qCombG + qCombU + qCombC) * 0.00055;
  let rekindled = 0;
  let emberHot = false;
  if (trunkBurn > 0 || emberHeat[i] > 0) {
    let heat = advanceHotspot(emberHeat[i], trunkBurn, Mg[i], dt);
    if (rain > 0 && heat > 0) heat = Math.max(0, heat - rain * 22 * dt);
    if (canRekindle(heat, Math.max(tg, tu, tc), Mg[i], retardant[i], windSpeed, windMag)) {
      const released = heat * 0.72;
      heat -= released;
      tg = Math.max(tg, 350 + released * 0.45);
      powerMW += released * 0.00055;
      rekindled = 1;
    }
    emberHeat[i] = heat;
    if (heat > 0) emberHot = true;
  }

  if (retardant[i] > 0 && tg > 380) {
    retardant[i] = Math.max(0, retardant[i] - 0.012 * dt);
  }

  o2Map[i] = clamp(o2, 0.15, 1.0);
  Tg2[i] = tg;
  Tu2[i] = tu;
  Tc2[i] = tc;

  scratch.powerMW = powerMW;
  scratch.rekindled = rekindled;
  scratch.emberHot = emberHot;
  scratch.surfaceHot = Math.max(tg, tu, tc) > T_AMB + 4.0;
}
