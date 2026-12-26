import { GRID_N } from '../config.js';

export function createLightning(margin) {
  const span = GRID_N - 2 * margin;
  const gx = margin + Math.floor(Math.random() * span);
  const gz = margin + Math.floor(Math.random() * span);
  return { action: 'lightning', gx, gz, radius: 5 };
}

export function createStorm({ onLightning, onWindChange }) {
  let lightningTimer;
  let windTimer;

  function reset() {
    lightningTimer = 16;
    windTimer = 26;
  }

  function tick(dt, currentWindDir) {
    lightningTimer -= dt;
    if (lightningTimer <= 0) {
      lightningTimer = 18 + Math.random() * 14;
      onLightning(createLightning(28));
    }

    windTimer -= dt;
    if (windTimer <= 0) {
      windTimer = 30;
      const windDir = (currentWindDir + 35 + Math.floor(Math.random() * 45)) % 360;
      onWindChange(windDir);
    }
  }

  return { reset, tick };
}
