import { applyAction } from './actions.js';
import { measureBuildingHeat } from './building-heat.js';
import { stepFire } from './fire.js';
import { stepFluid } from './fluid.js';
import { stepFuelWeather } from './fuel-weather.js';
import { wakeCellHalo } from './physics-utils.js';
import { encodeSnapshot } from './snapshot.js';
import { createState, inspectCell, updateEnvironment } from './state.js';

let state;
let epoch;

self.onmessage = (event) => {
  const trustedOrigin = self.location?.origin;
  const origin = event.origin;
  if (trustedOrigin && origin && origin !== 'null' && origin !== trustedOrigin) return;

  const message = event.data;
  if (message.type === 'init') {
    epoch = message.epoch;
    state = createState(message);
    for (const { gx, gz, r } of message.initialFires) {
      applyAction(state, { action: 'ignite', gx, gz, radius: r, strength: 1 });
    }
    for (const { gx, gz, r = 4, heat = 360 } of message.initialHotspots ?? []) {
      const rad = Math.max(1, Math.ceil(r));
      const r2 = rad * rad;
      for (let dz = -rad; dz <= rad; dz++) {
        const cz = gz + dz;
        if (cz < 1 || cz >= state.N - 1) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const cx = gx + dx;
          if (cx < 1 || cx >= state.N - 1) continue;
          const d2 = dx * dx + dz * dz;
          if (d2 > r2) continue;
          const i = cz * state.N + cx;
          if (state.riverMask[i] || state.terrainMask[i]) continue;
          const falloff = 1 - Math.sqrt(d2) / (rad + 0.5);
          state.emberHeat[i] = Math.max(state.emberHeat[i], heat * (0.55 + 0.45 * falloff));
          state.charMap[i] = Math.max(state.charMap[i], 0.72 * (0.6 + 0.4 * falloff));
          state.Fu[i] *= 0.25;
          state.Mg[i] = Math.min(state.Mg[i], 0.14);
        }
      }
      wakeCellHalo(state, gx, gz, Math.max(1, Math.ceil(rad / state.TILE) + 1));
    }
    self.postMessage({ type: 'ready', epoch });
    return;
  }

  if (!state || message.epoch !== epoch) return;

  if (message.type === 'env') {
    updateEnvironment(state, message);
  } else if (message.type === 'inspect') {
    self.postMessage({ type: 'inspectResult', epoch, data: inspectCell(state, message.gx, message.gz) });
  } else if (message.type === 'step') {
    updateSimulation(message);
  }
};

function updateSimulation({ dt, actions, buildingCells, environment, stateBuf, crownBuf, windBuf, tileBuf }) {
  const start = performance.now();
  if (environment) updateEnvironment(state, environment);
  const steamEvents = [];
  for (const action of actions) {
    const steam = applyAction(state, action);
    if (steam) steamEvents.push(steam);
  }
  stepFuelWeather(state, dt);
  stepFluid(state, dt);
  const fire = stepFire(state, dt);
  const buffers = { stateBuf, crownBuf, windBuf, tileBuf };
  const burned = encodeSnapshot(state, buffers);
  const stats = { ...fire, ...burned, steamEvents, physicsMs: performance.now() - start };
  const buildingHeat = measureBuildingHeat(state, buildingCells);

  self.postMessage(
    { type: 'snapshot', epoch, dt, stats, ...buildingHeat, ...buffers },
    [stateBuf, crownBuf, windBuf, tileBuf]
  );
}
