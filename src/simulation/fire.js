import { stepCell } from './combustion.js';
import { T_AMB, wakeTile } from './physics-utils.js';

export function stepFire(state, dt) {
  const { N, FN, TILE, TN, burnPeriod, tileActive, tileNext, riverMask, terrainMask,
    Tg, Tu, Tc, Tg2, Tu2, Tc2 } = state;

  tileNext.fill(0);
  const fScale = FN / N;
  const burnMultiplier = 1 + burnPeriod * 0.28;
  const events = { spottingEvents: [], fallingEvents: [] };
  const scratch = {
    nOffsets: [-1, 1, -N, N],
    ndx: [-1, 1, 0, 0],
    ndz: [0, 0, -1, 1],
    layer: { temp: 0, burn: 0, heat: 0, o2: 0 },
    powerMW: 0,
    rekindled: 0,
    emberHot: false,
    surfaceHot: false
  };

  let activeTiles = 0;
  let totalPowerMW = 0;
  let rekindled = 0;

  for (let tz = 0; tz < TN; tz++) {
    for (let tx = 0; tx < TN; tx++) {
      const tIdx = tz * TN + tx;
      if (!tileActive[tIdx]) continue;
      activeTiles++;

      const gxStart = tx * TILE;
      const gzStart = tz * TILE;
      const gxEnd = Math.min(N - 1, gxStart + TILE);
      const gzEnd = Math.min(N - 1, gzStart + TILE);

      let tileStillHot = false;
      let wakeL = false, wakeR = false, wakeU = false, wakeD = false;

      for (let gz = Math.max(1, gzStart); gz < gzEnd; gz++) {
        const fz = Math.min(FN - 1, (gz * fScale) | 0);
        for (let gx = Math.max(1, gxStart); gx < gxEnd; gx++) {
          const i = gz * N + gx;
          if (riverMask[i] || terrainMask[i]) {
            Tg2[i] = T_AMB;
            Tu2[i] = T_AMB;
            Tc2[i] = T_AMB;
            continue;
          }

          const fx = Math.min(FN - 1, (gx * fScale) | 0);
          stepCell(state, i, gx, gz, fz * FN + fx, dt, burnMultiplier, events, scratch);

          totalPowerMW += scratch.powerMW;
          rekindled += scratch.rekindled;
          if (scratch.emberHot) tileStillHot = true;
          if (scratch.surfaceHot) {
            tileStillHot = true;
            if (gx - gxStart <= 2) wakeL = true;
            if (gxEnd - 1 - gx <= 2) wakeR = true;
            if (gz - gzStart <= 2) wakeU = true;
            if (gzEnd - 1 - gz <= 2) wakeD = true;
          }
        }
      }

      if (tileStillHot) {
        tileNext[tIdx] = 1;
        if (wakeL) wakeTile(state, tx - 1, tz);
        if (wakeR) wakeTile(state, tx + 1, tz);
        if (wakeU) wakeTile(state, tx, tz - 1);
        if (wakeD) wakeTile(state, tx, tz + 1);
      }
    }
  }

  for (let tz = 0; tz < TN; tz++) {
    for (let tx = 0; tx < TN; tx++) {
      if (!tileActive[tz * TN + tx]) continue;
      const gxStart = tx * TILE;
      const gzStart = tz * TILE;
      for (let gz = gzStart; gz < gzStart + TILE; gz++) {
        let idx = gz * N + gxStart;
        for (let dx = 0; dx < TILE; dx++, idx++) {
          Tg[idx] = Tg2[idx];
          Tu[idx] = Tu2[idx];
          Tc[idx] = Tc2[idx];
        }
      }
    }
  }

  state.tileActive = tileNext;
  state.tileNext = tileActive;
  return { activeTiles, totalPowerMW, ...events, rekindled };
}
