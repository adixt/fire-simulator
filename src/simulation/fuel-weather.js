import { clamp } from './physics-utils.js';

const SWEEP_SECONDS = 1.5;
const ROWS_PER_BAND = 8;

export function speciesMoistureFactor(species) {
  return species === 2 ? 0.25 : species === 1 ? 1.38 : 0.88;
}

export function stepFuelWeather(state, dt) {
  const { N, NN, relHumidity, burnPeriod, riverMask, roadMask, terrainMask, speciesMap, Tg, Tu, Tc, Mg, Mu, Mc } = state;
  const bands = Math.ceil(N / ROWS_PER_BAND);
  const interval = SWEEP_SECONDS / bands;
  state.fuelWeatherElapsed += dt;
  if (state.fuelWeatherElapsed < interval) return;

  const ambient = clamp(relHumidity / 100, 0.08, 0.95);
  const drying = burnPeriod * 0.46;
  const groundRate = 1 - Math.exp(-(0.046 + 0.04 * burnPeriod) * SWEEP_SECONDS);
  const upperRate = 1 - Math.exp(-(0.017 + 0.018 * burnPeriod) * SWEEP_SECONDS);

  // A full sweep covers sleeping tiles as well, without touching every cell per step.
  while (state.fuelWeatherElapsed >= interval) {
    state.fuelWeatherElapsed -= interval;
    const first = state.fuelWeatherBand * ROWS_PER_BAND * N;
    const last = Math.min(NN, first + ROWS_PER_BAND * N);
    for (let i = first; i < last; i++) {
      if (riverMask[i] || roadMask[i] || terrainMask[i]) continue;
      const base = ambient * speciesMoistureFactor(speciesMap[i]);
      if (Tg[i] < 60) Mg[i] += (clamp(base * 0.85 * (1 - drying), 0.04, 0.92) - Mg[i]) * groundRate;
      if (Tu[i] < 65) Mu[i] += (clamp(base * 1.05 * (1 - drying * 0.7), 0.05, 0.95) - Mu[i]) * upperRate;
      if (Tc[i] < 70) Mc[i] += (clamp(base * 1.12 * (1 - drying * 0.6), 0.05, 0.98) - Mc[i]) * upperRate;
    }
    state.fuelWeatherBand = (state.fuelWeatherBand + 1) % bands;
  }
}
