import { GRID_N } from '../config.js';

export function heightMapFromImageData(rgba, width, height, { maxElevation = 42, waterLevel = 0.08 } = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Nieprawidłowe wymiary obrazu DEM.');
  }
  if (!rgba || rgba.length < width * height * 4) {
    throw new Error('Niepełne dane pikseli obrazu DEM.');
  }

  const luminance = new Float32Array(GRID_N * GRID_N);
  let minLum = Infinity;
  let maxLum = -Infinity;

  const sampleLum = (px, py) => {
    const cx = Math.min(width - 1, Math.max(0, px));
    const cy = Math.min(height - 1, Math.max(0, py));
    const offset = (cy * width + cx) * 4;
    return (0.299 * rgba[offset] + 0.587 * rgba[offset + 1] + 0.114 * rgba[offset + 2]) / 255;
  };

  for (let gz = 0; gz < GRID_N; gz++) {
    const fy = height === 1 ? 0 : (gz / (GRID_N - 1)) * (height - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(height - 1, y0 + 1);
    const ty = fy - y0;
    for (let gx = 0; gx < GRID_N; gx++) {
      const fx = width === 1 ? 0 : (gx / (GRID_N - 1)) * (width - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(width - 1, x0 + 1);
      const tx = fx - x0;

      const top = sampleLum(x0, y0) * (1 - tx) + sampleLum(x1, y0) * tx;
      const bottom = sampleLum(x0, y1) * (1 - tx) + sampleLum(x1, y1) * tx;
      const lum = top * (1 - ty) + bottom * ty;
      luminance[gz * GRID_N + gx] = lum;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
  }

  const span = maxLum - minLum;
  const stretch = span > 0.01;
  const heightMap = new Float32Array(GRID_N * GRID_N);
  const waterMask = new Uint8Array(GRID_N * GRID_N);
  const landSpan = Math.max(0.01, 1 - waterLevel);

  for (let i = 0; i < GRID_N * GRID_N; i++) {
    const v = stretch ? (luminance[i] - minLum) / span : luminance[i];
    if (v <= waterLevel) {
      waterMask[i] = 1;
      heightMap[i] = 0.8;
    } else {
      heightMap[i] = 1.2 + ((v - waterLevel) / landSpan) * maxElevation;
    }
  }

  return { heightMap, waterMask };
}

export function createDemScenario(baseScenario, { heightMap, waterMask, name = 'DEM' }) {
  const cleanName = String(name || 'DEM').replace(/\.[^.]+$/, '').slice(0, 32) || 'DEM';
  return {
    ...baseScenario,
    id: 'sandbox',
    badge: 'DEM PNG',
    title: `Mapa DEM: ${cleanName}`,
    desc: `Teren wczytany z obrazu wysokościowego „${cleanName}”. Testuj fizykę ognia i jednostki na własnej mapie.`,
    budget: Infinity,
    regen: 0,
    duration: 0,
    buildings: [],
    initialFires: [],
    storm: false,
    canyon: false,
    bridges: [],
    customDem: { heightMap, waterMask, name: cleanName }
  };
}
