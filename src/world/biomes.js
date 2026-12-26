export function assignCellBiome({ speciesMap, fuelG, fuelU, fuelC }, i, { bio, height, nearWater, rand }) {
  let species;
  let fg;
  let fu;
  let fc;

  if (bio > 0.28 && height > 16) {
    species = 2;
    fg = 0.95; fu = 0.9; fc = 0.92;
  } else if (bio < -0.14 || nearWater) {
    species = 1;
    fg = 0.72; fu = 0.78; fc = 0.85;
  } else {
    species = 0;
    fg = 0.88; fu = 0.86; fc = 0.95;
  }

  const jitter = 0.82 + rand() * 0.34;
  speciesMap[i] = species;
  fuelG[i] = Math.min(1, fg * jitter);
  fuelU[i] = Math.min(1, fu * jitter);
  fuelC[i] = Math.min(1, fc * jitter);
}
