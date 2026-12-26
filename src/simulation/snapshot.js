import { T_AMB, clamp } from './physics-utils.js';

export function encodeSnapshot(state, { stateBuf, crownBuf, windBuf, tileBuf }) {
  const { NN, FNN, CELL, Tg, Tu, Tc, Mg, Fg, Fc, riverMask, charMap, retardant, vx, vz, wz, vort, tileActive } = state;
  const stateRGBA = new Uint8Array(stateBuf);
  const crownRGBA = new Uint8Array(crownBuf);
  const windRGBA = new Uint8Array(windBuf);
  const tileMaskOut = new Uint8Array(tileBuf);
  let burnedCells = 0;
  let totalLandCells = 0;

  for (let i = 0; i < NN; i++) {
    const o = i * 4;
    if (!riverMask[i]) {
      totalLandCells++;
      if (charMap[i] > 0.42) burnedCells++;
    }
    const maxT = Math.max(Tg[i], Tu[i]);
    stateRGBA[o]     = clamp(((maxT - T_AMB) / 1000) * 255, 0, 255) | 0;
    stateRGBA[o + 1] = clamp(charMap[i] * 255, 0, 255) | 0;
    stateRGBA[o + 2] = clamp(Mg[i] * 255, 0, 255) | 0;
    stateRGBA[o + 3] = clamp(retardant[i] * 255, 0, 255) | 0;

    crownRGBA[o]     = clamp(((Tc[i] - T_AMB) / 1050) * 255, 0, 255) | 0;
    crownRGBA[o + 1] = clamp(Fc[i] * 255, 0, 255) | 0;
    crownRGBA[o + 2] = clamp(((Tg[i] - T_AMB) / 1000) * 255, 0, 255) | 0;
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
    burnedHa: burnedCells * (CELL * CELL) / 10000
  };
}
