import { applyAction } from './actions.js';
import { measureBuildingHeat } from './building-heat.js';
import { stepFire } from './fire.js';
import { stepFluid } from './fluid.js';
import { stepFuelWeather } from './fuel-weather.js';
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
      applyAction(state, { action: 'ignite', gx: gx | 0, gz: gz | 0, radius: r, strength: 1 });
    }
    for (const { gx, gz, r = 4, heat = 360 } of message.initialHotspots ?? []) {
      applyAction(state, {
        action: 'hotspot',
        gx: gx | 0,
        gz: gz | 0,
        radius: Math.max(1, Number(r) || 4),
        heat: Math.max(0, Number(heat) || 360)
      });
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
