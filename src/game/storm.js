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
  let pendingWindDir = null;

  function reset() {
    lightningTimer = 16;
    windTimer = 26;
    pendingWindDir = null;
  }

  function tick(dt, currentWindDir, { lightning = true, windShifts = true } = {}) {
    if (lightning) {
      lightningTimer -= dt;
      if (lightningTimer <= 0) {
        lightningTimer = 18 + Math.random() * 14;
        onLightning(createLightning(28));
      }
    }

    if (windShifts) {
      windTimer -= dt;
      if (windTimer <= 20 && pendingWindDir === null) {
        pendingWindDir = (currentWindDir + 35 + Math.floor(Math.random() * 45)) % 360;
      }
      if (windTimer <= 0) {
        windTimer = 30;
        const windDir = pendingWindDir ?? (currentWindDir + 35 + Math.floor(Math.random() * 45)) % 360;
        pendingWindDir = null;
        onWindChange(windDir);
      }
    }
  }

  function getForecast() {
    return {
      lightningIn: Math.max(0, lightningTimer),
      windShiftIn: Math.max(0, windTimer),
      nextWindDir: pendingWindDir
    };
  }

  return { reset, tick, getForecast };
}
