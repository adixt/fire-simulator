import { T_AMB, clamp } from './physics-utils.js';

/* --- SOLVER PŁYNÓW 2.5D (STABLE FLUIDS + PIROKONWEKCJA + WIROWOŚĆ) --- */
export function stepFluid(state, dt) {
  const { N, FN, WORLD, Tg, Tu, Tc, slopeX, slopeZ, windDirDeg, windSpeed, vx, vz, vz0, vx0, wz, vort, div, p } = state;
  const rad = windDirDeg * Math.PI / 180;
  const wms = windSpeed / 3.6;
  const ambX = Math.sin(rad) * wms;
  const ambZ = -Math.cos(rad) * wms;
  const ratio = N / FN;

  for (let fz = 1; fz < FN - 1; fz++) {
    const gz = Math.min(N - 2, (fz * ratio) | 0);
    for (let fx = 1; fx < FN - 1; fx++) {
      const gx = Math.min(N - 2, (fx * ratio) | 0);
      const fi = fz * FN + fx;
      const gi = gz * N + gx;

      const maxT = Math.max(Tg[gi], Tu[gi], Tc[gi]);
      const dT = Math.max(0, maxT - T_AMB);

      const targetWz = Math.min(26.0, dT * 0.026);
      wz[fi] += (targetWz - wz[fi]) * Math.min(1.0, dt * 3.2);

      const sx = slopeX[gi], sz = slopeZ[gi];
      const deflectX = ambX - sx * (ambX * sx + ambZ * sz) * 0.45;
      const deflectZ = ambZ - sz * (ambX * sx + ambZ * sz) * 0.45;

      vx[fi] += (deflectX - vx[fi]) * Math.min(1.0, dt * 0.85);
      vz[fi] += (deflectZ - vz[fi]) * Math.min(1.0, dt * 0.85);
    }
  }

  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      const dwx = (wz[fi + 1] - wz[fi - 1]) * 0.5;
      const dwz = (wz[fi + FN] - wz[fi - FN]) * 0.5;
      vx[fi] += dwx * dt * 1.15;
      vz[fi] += dwz * dt * 1.15;
      vort[fi] = (vz[fi + 1] - vz[fi - 1]) - (vx[fi + FN] - vx[fi - FN]);
    }
  }

  for (let fz = 2; fz < FN - 2; fz++) {
    for (let fx = 2; fx < FN - 2; fx++) {
      const fi = fz * FN + fx;
      const nx = Math.abs(vort[fi + 1]) - Math.abs(vort[fi - 1]);
      const nz = Math.abs(vort[fi + FN]) - Math.abs(vort[fi - FN]);
      const len = Math.hypot(nx, nz) + 1e-4;
      const eps = 0.28 * dt;
      vx[fi] += (nz / len) * vort[fi] * eps;
      vz[fi] -= (nx / len) * vort[fi] * eps;
    }
  }

  vx0.set(vx); vz0.set(vz);
  const scale = dt / (WORLD / FN);
  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      const x = clamp(fx - vx0[fi] * scale, 0.5, FN - 1.5);
      const z = clamp(fz - vz0[fi] * scale, 0.5, FN - 1.5);
      const x0 = x | 0, z0 = z | 0;
      const tx = x - x0, tz = z - z0;
      const i00 = z0 * FN + x0;
      const i10 = i00 + 1;
      const i01 = i00 + FN;
      const i11 = i01 + 1;

      vx[fi] = (1 - tx) * ((1 - tz) * vx0[i00] + tz * vx0[i01]) + tx * ((1 - tz) * vx0[i10] + tz * vx0[i11]);
      vz[fi] = (1 - tx) * ((1 - tz) * vz0[i00] + tz * vz0[i01]) + tx * ((1 - tz) * vz0[i10] + tz * vz0[i11]);
    }
  }

  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      div[fi] = -0.5 * ((vx[fi + 1] - vx[fi - 1]) + (vz[fi + FN] - vz[fi - FN]));
      p[fi] = 0;
    }
  }
  for (let iter = 0; iter < 4; iter++) {
    for (let fz = 1; fz < FN - 1; fz++) {
      for (let fx = 1; fx < FN - 1; fx++) {
        const fi = fz * FN + fx;
        p[fi] = (div[fi] + p[fi - 1] + p[fi + 1] + p[fi - FN] + p[fi + FN]) * 0.25;
      }
    }
  }
  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      vx[fi] = clamp(vx[fi] - 0.5 * (p[fi + 1] - p[fi - 1]), -32, 32);
      vz[fi] = clamp(vz[fi] - 0.5 * (p[fi + FN] - p[fi - FN]), -32, 32);
    }
  }
}
