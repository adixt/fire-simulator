export { T_AMB } from './temperature.js';

export function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

export function wakeTile({ TN, tileActive, tileNext }, tx, tz) {
  if (tx >= 0 && tx < TN && tz >= 0 && tz < TN) {
    const idx = tz * TN + tx;
    tileActive[idx] = 1;
    tileNext[idx] = 1;
  }
}

export function wakeCellHalo(state, gx, gz, radiusTiles) {
  const { TILE } = state;
  const tx0 = Math.floor(gx / TILE);
  const tz0 = Math.floor(gz / TILE);
  for (let dz = -radiusTiles; dz <= radiusTiles; dz++) {
    for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
      wakeTile(state, tx0 + dx, tz0 + dz);
    }
  }
}
