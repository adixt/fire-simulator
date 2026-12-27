import { T_AMB, clamp, wakeCellHalo } from './physics-utils.js';
import { quenchHotspot } from './hotspots.js';
import { waterRemainingAfterFlight } from './water-drop.js';

export function applyAction(state, cmd) {
  const { N, TILE, riverMask, terrainMask, Tg, Tu, Tc, Fg, Fu, Fc, Mg, Mu, Mc, retardant, charMap, emberHeat } = state;
  if (cmd.action === 'extinguishAll') {
    Tg.fill(T_AMB);
    Tu.fill(T_AMB);
    Tc.fill(T_AMB);
    state.Tg2.fill(T_AMB);
    state.Tu2.fill(T_AMB);
    state.Tc2.fill(T_AMB);
    emberHeat.fill(0);
    state.tileActive.fill(0);
    state.tileNext.fill(0);
    state.o2Map.fill(1.0);
    return;
  }
  const gx0 = cmd.gx | 0;
  const gz0 = cmd.gz | 0;
  const rad = Math.max(1, Math.ceil(cmd.radius || 5));
  const r2 = rad * rad;
  const airWater = cmd.action === 'water' && cmd.source === 'aircraft';
  const heliWater = cmd.action === 'water' && cmd.source === 'helicopter';
  const spotIgnition = cmd.action === 'ignite' && (cmd.source === 'ember' || cmd.source === 'treefall');
  let releasedWater = 0;
  let evaporatedWater = 0;
  let vaporX = 0;
  let vaporZ = 0;

  for (let dz = -rad; dz <= rad; dz++) {
    const gz = gz0 + dz;
    if (gz < 1 || gz >= N - 1) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const gx = gx0 + dx;
      if (gx < 1 || gx >= N - 1) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const falloff = 1.0 - Math.sqrt(d2) / (rad + 0.5);
      const plateau = clamp(falloff * 1.6, 0.25, 1.0);
      const i = gz * N + gx;
      if (riverMask[i] || terrainMask[i]) continue;

      if (spotIgnition) {
        if (Fg[i] <= 0.005 || retardant[i] > 0.35 || Mg[i] > 0.28) continue;
        const str = clamp(cmd.strength ?? 0.65, 0.2, 1.0);
        Tg[i] = Math.max(Tg[i], T_AMB + (360 + 220 * falloff) * str);
        Mg[i] = Math.max(0, Mg[i] - 0.25 * falloff * str);
      } else if (cmd.action === 'ignite' || cmd.action === 'lightning') {
        if (retardant[i] > 0.45 && cmd.action !== 'lightning') continue;
        const boost = cmd.action === 'lightning' ? 920 : 760;
        Tg[i] = Math.max(Tg[i], T_AMB + boost * (0.55 + 0.45 * falloff));
        Mg[i] = Math.max(0, Mg[i] - 0.65 * falloff);
        if (cmd.action === 'lightning') {
          Tu[i] = Math.max(Tu[i], 680 * falloff);
          Tc[i] = Math.max(Tc[i], 560 * falloff);
          Mu[i] *= 0.25; Mc[i] *= 0.3;
        }
      } else if (cmd.action === 'backburn') {
        if (retardant[i] > 0.45) continue;
        Tg[i] = Math.max(Tg[i], T_AMB + 520 * (0.6 + 0.4 * falloff));
        Mg[i] = Math.max(0, Mg[i] - 0.55 * falloff);
      } else if (cmd.action === 'water') {
        const dose = (cmd.strength ?? 1.0) * (airWater ? falloff : plateau);
        let cool = dose;
        if (airWater || heliWater) {
          const retained = waterRemainingAfterFlight(Math.max(Tg[i], Tu[i], Tc[i]));
          cool *= heliWater ? 0.62 + 0.38 * retained : retained;
          const evaporated = dose - cool;
          releasedWater += dose;
          evaporatedWater += evaporated;
          vaporX += gx * evaporated;
          vaporZ += gz * evaporated;
        }
        const coolFactor = airWater ? 0.88 : 1.06;
        Tg[i] = T_AMB + (Tg[i] - T_AMB) * Math.max(0.02, 1.0 - coolFactor * cool);
        Tu[i] = T_AMB + (Tu[i] - T_AMB) * Math.max(0.02, 1.0 - coolFactor * cool);
        Tc[i] = T_AMB + (Tc[i] - T_AMB) * Math.max(0.02, 1.0 - coolFactor * cool);
        Mg[i] = Math.min(1.0, Mg[i] + 0.95 * cool);
        Mu[i] = Math.min(1.0, Mu[i] + 0.85 * cool);
        Mc[i] = Math.min(1.0, Mc[i] + 0.85 * cool);
        emberHeat[i] = quenchHotspot(emberHeat[i], cool);
      } else if (cmd.action === 'retardant') {
        const str = plateau * (cmd.strength || 1.0);
        retardant[i] = Math.min(1.0, retardant[i] + 0.98 * str);
        Mg[i] = Math.min(1.0, Mg[i] + 0.65 * str);
        Mu[i] = Math.min(1.0, Mu[i] + 0.65 * str);
        Mc[i] = Math.min(1.0, Mc[i] + 0.65 * str);
        Tg[i] = T_AMB + (Tg[i] - T_AMB) * (1.0 - 0.65 * str);
        Tu[i] = T_AMB + (Tu[i] - T_AMB) * (1.0 - 0.65 * str);
        Tc[i] = T_AMB + (Tc[i] - T_AMB) * (1.0 - 0.65 * str);
      } else if (cmd.action === 'firebreak') {
        Fg[i] = 0;
        Fu[i] = 0;
        Fc[i] = 0;
        Tg[i] = Math.min(Tg[i], 90);
        Tu[i] = Math.min(Tu[i], 90);
        Tc[i] = Math.min(Tc[i], 90);
        emberHeat[i] *= 0.15;
        charMap[i] = Math.max(charMap[i], 0.35);
      } else if (cmd.action === 'hotspot') {
        const heat = Math.max(0, Number(cmd.heat) || 360);
        emberHeat[i] = Math.max(emberHeat[i], heat * (0.55 + 0.45 * falloff));
        charMap[i] = Math.max(charMap[i], 0.72 * (0.6 + 0.4 * falloff));
        Fu[i] *= 0.25;
        Mg[i] = Math.min(Mg[i], 0.14);
      }
    }
  }
  const tileR = Math.max(1, Math.ceil(rad / TILE) + 1);
  wakeCellHalo(state, gx0, gz0, tileR);
  if (releasedWater > 0) {
    return {
      gx: evaporatedWater > 0 ? vaporX / evaporatedWater : gx0,
      gz: evaporatedWater > 0 ? vaporZ / evaporatedWater : gz0,
      fraction: evaporatedWater / releasedWater
    };
  }
}
