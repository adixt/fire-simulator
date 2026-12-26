import { clamp } from './physics-utils.js';

export function waterRemainingAfterFlight(temperature) {
  const nearCore = clamp((temperature - 480) / 120, 0, 1);
  const aboveCore = clamp((temperature - 600) / 400, 0, 1);
  return 1 - nearCore * 0.70 - aboveCore * 0.15;
}
