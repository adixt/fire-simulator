import { T_AMB, clamp, wakeTile } from './physics-utils.js';
import { advanceHotspot, canRekindle } from './hotspots.js';

export function stepFire(state, dt) {
  const { N, FN, TILE, TN, windSpeed, burnPeriod, tileActive, tileNext, riverMask, terrainMask, vx, vz, wz, rand,
    Tg, Tu, Tc, Tg2, Tu2, Tc2, slopeX, slopeZ, retardant, speciesMap, o2Map,
    Mg, Mu, Mc, Fg, Fu, Fc, charMap, trunkHP, emberHeat } = state;

  tileNext.fill(0);
  const fScale = FN / N;
  const burnMultiplier = 1 + burnPeriod * 0.28;
  const nOffsets = [-1, 1, -N, N];
  const ndx = [-1, 1, 0, 0];
  const ndz = [0, 0, -1, 1];

  let activeTiles = 0;
  let totalPowerMW = 0;
  let rekindled = 0;

  const spottingEvents = [];
  const fallingEvents = [];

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
            Tg2[i] = T_AMB; Tu2[i] = T_AMB; Tc2[i] = T_AMB;
            continue;
          }

          const fx = Math.min(FN - 1, (gx * fScale) | 0);
          const fi = fz * FN + fx;
          const wvx = vx[fi];
          const wvz = vz[fi];
          const wwz = wz[fi];
          const windMag = Math.hypot(wvx, wvz);

          let tg = Tg[i], tu = Tu[i], tc = Tc[i];
          const sx = slopeX[i], sz = slopeZ[i];

          let heatInG = 0, heatInU = 0, heatInC = 0;
          for (let k = 0; k < 4; k++) {
            const ni = i + nOffsets[k];
            const dirX = -ndx[k], dirZ = -ndz[k];
            const windAlign = Math.max(0, wvx * dirX + wvz * dirZ);
            const slopeAlign = Math.max(0, sx * dirX + sz * dirZ);
            const boost = 1.0 + windAlign * 0.24 + slopeAlign * 3.1;

            const nTg = Tg[ni];
            if (nTg > tg) {
              const radTerm = nTg > 260 ? Math.pow((nTg - 220) * 0.0014, 3.2) * 185 : 0;
              heatInG += ((nTg - tg) * 0.28 + radTerm) * boost;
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

          let o2 = o2Map[i];
          o2 = clamp(o2 + (1.0 - o2) * (0.45 + windMag * 0.12) * dt, 0.18, 1.0);

          // --- WARSTWA 0: ŚCIÓŁKA ---
          let qCombG = 0;
          tg += heatInG * dt * 0.82;
          if (tg > 85 && Mg[i] > 0) {
            const evap = Math.min(Mg[i], (tg - 85) * 0.0042 * dt);
            Mg[i] -= evap;
            tg -= evap * 240;
          }
          if (tg > 250 && Fg[i] > 0.005 && Mg[i] < 0.18) {
            const rate = clamp((tg - 240) / 520, 0.08, 1.5) * Fg[i] * o2 * retBlock * resinBoost;
            const burn = Math.min(Fg[i], rate * 0.24 * burnMultiplier * dt);
            Fg[i] -= burn;
            qCombG = burn * 3200;
            tg += qCombG;
            o2 -= burn * 0.85;
            charMap[i] = Math.min(1.0, charMap[i] + burn * 1.9);
          }
          tg -= (tg - T_AMB) * (0.22 + windMag * 0.008) * dt;
          tg = clamp(tg, T_AMB, 1080);

          // --- WARSTWA 1: PODSZYT / PNIE ---
          let qCombU = 0;
          let trunkBurn = 0;
          tu += heatInU * dt * 0.68;
          if (tu > 92 && Mu[i] > 0) {
            const evap = Math.min(Mu[i], (tu - 92) * 0.0034 * dt);
            Mu[i] -= evap;
            tu -= evap * 260;
          }
          if (tu > 290 && Fu[i] > 0.005 && Mu[i] < 0.16) {
            const flaming = tu > 360 ? 1.0 : 0.35;
            const rate = clamp((tu - 270) / 560, 0.06, 1.4) * Fu[i] * o2 * retBlock * resinBoost * flaming;
            const burn = Math.min(Fu[i], rate * 0.14 * burnMultiplier * dt);
            trunkBurn = burn;
            Fu[i] -= burn;
            qCombU = burn * 3650;
            tu += qCombU;
            o2 -= burn * 0.7;
            charMap[i] = Math.min(1.0, charMap[i] + burn * 1.4);

            if (trunkHP[i] > 0) {
              trunkHP[i] -= burn * 1.35;
              if (trunkHP[i] <= 0 && fallingEvents.length < 18) {
                trunkHP[i] = -1;
                fallingEvents.push({ gx, gz, vx: wvx + sx * 4, vz: wvz + sz * 4 });
              }
            }
          }
          tu -= (tu - T_AMB) * 0.16 * dt;
          tu = clamp(tu, T_AMB, 1120);

          // --- WARSTWA 2: KORONY ---
          let qCombC = 0;
          tc += heatInC * dt * 0.72;
          if (tc > 96 && Mc[i] > 0) {
            const evap = Math.min(Mc[i], (tc - 96) * 0.0038 * dt);
            Mc[i] -= evap;
            tc -= evap * 250;
          }
          if (tc > 325 && Fc[i] > 0.005 && Mc[i] < 0.15) {
            const rate = clamp((tc - 305) / 560, 0.1, 1.65) * Fc[i] * o2 * retBlock * resinBoost;
            const burn = Math.min(Fc[i], rate * 0.21 * burnMultiplier * dt);
            Fc[i] -= burn;
            qCombC = burn * 4100;
            tc += qCombC;
            o2 -= burn * 0.6;
            charMap[i] = Math.min(1.0, charMap[i] + burn * 1.2);

            if (tc > 520 && wwz > 5.0 && spottingEvents.length < 14 && rand() < 0.0038 * dt * (1 + windMag * 0.15)) {
              spottingEvents.push({
                gx, gz,
                vx: wvx * (0.95 + rand() * 0.55) + (rand() - 0.5) * 3.0,
                vy: 7.0 + wwz * (0.55 + rand() * 0.45),
                vz: wvz * (0.95 + rand() * 0.55) + (rand() - 0.5) * 3.0,
                temp: tc
              });
            }
          }
          tc -= (tc - T_AMB) * (0.19 + windMag * 0.01) * dt;
          tc = clamp(tc, T_AMB, 1160);

          if (trunkBurn > 0 || emberHeat[i] > 0) {
            let heat = advanceHotspot(emberHeat[i], trunkBurn, Mg[i], dt);
            if (canRekindle(heat, Math.max(tg, tu, tc), Mg[i], retardant[i], windSpeed, windMag)) {
              const released = heat * 0.72;
              heat -= released;
              tg = Math.max(tg, 350 + released * 0.45);
              totalPowerMW += released * 0.00055;
              rekindled++;
            }
            emberHeat[i] = heat;
            if (heat > 0) tileStillHot = true;
          }
          if (retardant[i] > 0 && tg > 380) {
            retardant[i] = Math.max(0, retardant[i] - 0.012 * dt);
          }

          o2Map[i] = clamp(o2, 0.15, 1.0);
          Tg2[i] = tg; Tu2[i] = tu; Tc2[i] = tc;

          const peakT = Math.max(tg, tu, tc);
          totalPowerMW += (qCombG + qCombU + qCombC) * 0.00055;

          if (peakT > T_AMB + 4.0) {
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
      const tIdx = tz * TN + tx;
      if (!tileActive[tIdx]) continue;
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
  return { activeTiles, totalPowerMW, spottingEvents, fallingEvents, rekindled };
}
