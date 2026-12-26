import { T_AMB, wakeCellHalo } from './physics-utils.js';

export function applyAction(state, cmd) {
  const { N, TILE, riverMask, Tg, Tu, Tc, Fg, Fu, Fc, Mg, Mu, Mc, retardant, charMap } = state;
  const gx0 = cmd.gx | 0;
  const gz0 = cmd.gz | 0;
  const rad = Math.max(1, Math.ceil(cmd.radius || 5));
  const r2 = rad * rad;

  for (let dz = -rad; dz <= rad; dz++) {
    const gz = gz0 + dz;
    if (gz < 1 || gz >= N - 1) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const gx = gx0 + dx;
      if (gx < 1 || gx >= N - 1) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const falloff = 1.0 - Math.sqrt(d2) / (rad + 0.5);
      const i = gz * N + gx;
      if (riverMask[i]) continue;

      if (cmd.action === 'ignite' || cmd.action === 'lightning') {
        if (retardant[i] > 0.45 && cmd.action !== 'lightning') continue;
        const boost = cmd.action === 'lightning' ? 920 : 760;
        Tg[i] = Math.max(Tg[i], T_AMB + boost * (0.55 + 0.45 * falloff));
        Mg[i] = Math.max(0, Mg[i] - 0.65 * falloff);
        if (cmd.action === 'lightning') {
          Tu[i] = Math.max(Tu[i], 680 * falloff);
          Tc[i] = Math.max(Tc[i], 560 * falloff);
          Mu[i] *= 0.25; Mc[i] *= 0.3;
        }
      } else if (cmd.action === 'water') {
        const cool = (cmd.strength || 1.0) * falloff;
        Tg[i] = T_AMB + (Tg[i] - T_AMB) * Math.max(0.05, 1.0 - 0.88 * cool);
        Tu[i] = T_AMB + (Tu[i] - T_AMB) * Math.max(0.05, 1.0 - 0.85 * cool);
        Tc[i] = T_AMB + (Tc[i] - T_AMB) * Math.max(0.05, 1.0 - 0.88 * cool);
        Mg[i] = Math.min(1.0, Mg[i] + 0.85 * cool);
        Mu[i] = Math.min(1.0, Mu[i] + 0.72 * cool);
        Mc[i] = Math.min(1.0, Mc[i] + 0.72 * cool);
      } else if (cmd.action === 'retardant') {
        const str = falloff * (cmd.strength || 1.0);
        retardant[i] = Math.min(1.0, retardant[i] + 0.95 * str);
        Mg[i] = Math.min(1.0, Mg[i] + 0.55 * str);
        Mu[i] = Math.min(1.0, Mu[i] + 0.55 * str);
        Mc[i] = Math.min(1.0, Mc[i] + 0.55 * str);
        Tg[i] = T_AMB + (Tg[i] - T_AMB) * (1.0 - 0.55 * str);
        Tu[i] = T_AMB + (Tu[i] - T_AMB) * (1.0 - 0.55 * str);
        Tc[i] = T_AMB + (Tc[i] - T_AMB) * (1.0 - 0.55 * str);
      } else if (cmd.action === 'firebreak') {
        Fg[i] *= 0.04;
        Fu[i] *= 0.05;
        Fc[i] *= 0.12;
        Tg[i] = Math.min(Tg[i], 90);
        charMap[i] = Math.max(charMap[i], 0.35);
      }
    }
  }
  const tileR = Math.max(1, Math.ceil(rad / TILE) + 1);
  wakeCellHalo(state, gx0, gz0, tileR);
}
