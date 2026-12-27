import { clamp } from './physics-utils.js';
import { T_AMB, SURFACE_TEMPERATURE_SPAN, CROWN_TEMPERATURE_SPAN } from './temperature.js';
import { HOTSPOT_SURFACE_LIMIT, HOTSPOT_TEMPERATURE_SPAN, VISIBLE_EMBER_HEAT } from './hotspots.js';

export function encodeSnapshot(state, { stateBuf, crownBuf, windBuf, tileBuf }) {
  const { N, NN, FNN, CELL, windSpeed, Tg, Tu, Tc, Mg, Fg, Fc, riverMask, roadMask, terrainMask,
    charMap, emberHeat, retardant, vx, vz, wz, vort, tileActive } = state;
  const stateRGBA = new Uint8Array(stateBuf);
  const crownRGBA = new Uint8Array(crownBuf);
  const windRGBA = new Uint8Array(windBuf);
  const tileMaskOut = new Uint8Array(tileBuf);
  let burnedCells = 0;
  let totalLandCells = 0;
  let hotspots = 0;
  let activeFireCells = 0;
  let rekindleRisk = 0;

  for (let i = 0; i < NN; i++) {
    const o = i * 4;
    if (!riverMask[i] && !roadMask[i] && !terrainMask[i]) {
      totalLandCells++;
      if (charMap[i] > 0.42) burnedCells++;
    }
    const maxT = Math.max(Tg[i], Tu[i]);
    const peakT = Math.max(maxT, Tc[i]);
    if (peakT >= 160) activeFireCells++;
    if (emberHeat[i] >= VISIBLE_EMBER_HEAT && peakT < HOTSPOT_SURFACE_LIMIT) hotspots++;
    if (windSpeed >= 24 && emberHeat[i] >= 175 && peakT < HOTSPOT_SURFACE_LIMIT
      && retardant[i] < 0.45 && Mg[i] < 0.22) {
      const gx = i % N;
      const hasNearbyFuel = Fg[i] > 0.15
        || (gx > 0 && Fg[i - 1] > 0.15)
        || (gx < N - 1 && Fg[i + 1] > 0.15)
        || (i >= N && Fg[i - N] > 0.15)
        || (i + N < NN && Fg[i + N] > 0.15);
      if (hasNearbyFuel) rekindleRisk++;
    }
    stateRGBA[o]     = clamp(((maxT - T_AMB) / SURFACE_TEMPERATURE_SPAN) * 255, 0, 255) | 0;
    stateRGBA[o + 1] = clamp(charMap[i] * 255, 0, 255) | 0;
    stateRGBA[o + 2] = clamp(Mg[i] * 255, 0, 255) | 0;
    stateRGBA[o + 3] = clamp(retardant[i] * 255, 0, 255) | 0;

    crownRGBA[o]     = clamp(((Tc[i] - T_AMB) / CROWN_TEMPERATURE_SPAN) * 255, 0, 255) | 0;
    crownRGBA[o + 1] = clamp(Fc[i] * 255, 0, 255) | 0;
    // Blue carries hidden trunk heat; the exposed temperatures still drive flames and smoke.
    crownRGBA[o + 2] = clamp(emberHeat[i] / HOTSPOT_TEMPERATURE_SPAN * 255, 0, 255) | 0;
    crownRGBA[o + 3] = clamp(Fg[i] * 255, 0, 255) | 0;
  }

  for (let i = 0; i < FNN; i++) {
    const o = i * 4;
    windRGBA[o]     = clamp((vx[i] / 32) * 127.5 + 127.5, 0, 255) | 0;
    windRGBA[o + 1] = clamp((vz[i] / 32) * 127.5 + 127.5, 0, 255) | 0;
    windRGBA[o + 2] = clamp((wz[i] / 26) * 255, 0, 255) | 0;
    windRGBA[o + 3] = clamp((vort[i] / 12) * 127.5 + 127.5, 0, 255) | 0;
  }

  for (let i = 0; i < tileActive.length; i++) {
    tileMaskOut[i] = tileActive[i] ? 255 : 0;
  }

  return {
    burnedPct: totalLandCells > 0 ? (burnedCells / totalLandCells) * 100 : 0,
    burnedHa: burnedCells * (CELL * CELL) / 10000,
    hotspots,
    activeFireCells,
    rekindleRisk
  };
}
