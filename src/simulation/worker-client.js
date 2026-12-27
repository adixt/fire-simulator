import { FLUID_N, GRID_N, TILE_SIZE, TILES_N, WORLD_SIZE } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';

function createBuffers() {
  return {
    stateBuf: new ArrayBuffer(GRID_N * GRID_N * 4),
    crownBuf: new ArrayBuffer(GRID_N * GRID_N * 4),
    windBuf: new ArrayBuffer(FLUID_N * FLUID_N * 4),
    tileBuf: new ArrayBuffer(TILES_N * TILES_N)
  };
}

function getBuffers({ stateBuf, crownBuf, windBuf, tileBuf }) {
  return { stateBuf, crownBuf, windBuf, tileBuf };
}

export function createWorkerClient({ onSnapshot, onInspect, onError }) {
  const worker = new Worker(new URL('./physics-worker.js', import.meta.url), { type: 'module' });
  let epoch = 0;
  let ready = false;
  let actions = [];
  let current = createBuffers();
  let available = createBuffers();

  // The worker writes to one buffer set while the renderer reads the other.
  worker.onmessage = ({ data: message }) => {
    if (message.type === 'snapshot') {
      if (message.epoch === epoch) {
        available = current;
        current = getBuffers(message);
        onSnapshot(message);
      } else {
        available = getBuffers(message);
      }
      return;
    }

    if (message.epoch !== epoch) return;
    if (message.type === 'ready') ready = true;
    if (message.type === 'inspectResult') onInspect(message.data);
  };
  worker.onerror = onError;

  function start(mission, world, environment = mission) {
    epoch++;
    ready = false;
    actions = [];
    worker.postMessage({
      type: 'init',
      epoch,
      gridN: GRID_N,
      tileSize: TILE_SIZE,
      fluidN: FLUID_N,
      worldSize: WORLD_SIZE,
      seed: mission.seed,
      windSpeed: environment.windSpeed,
      windDir: environment.windDir,
      rh: environment.rh,
      burnPeriod: environment.burnPeriod,
      rain: environment.rain ?? 0,
      slopeX: world.slopeX,
      slopeZ: world.slopeZ,
      riverMask: world.riverMask,
      roadMask: world.roadMask,
      terrainMask: world.terrainMask,
      speciesMap: world.speciesMap,
      fuelG: world.fuelG,
      fuelU: world.fuelU,
      fuelC: world.fuelC,
      initialFires: mission.initialFires.map(({ x, z, r }) => ({ ...worldToGrid(x, z), r })),
      initialHotspots: (mission.initialHotspots ?? []).map(({ x, z, r = 4, heat = 360 }) => ({ ...worldToGrid(x, z), r, heat }))
    });
  }

  function step(dt, buildingCells, environment) {
    if (!ready || !available) return;

    worker.postMessage(
      { type: 'step', epoch, dt, actions, buildingCells, environment, ...available },
      Object.values(available)
    );
    actions = [];
    available = null;
  }

  return {
    initialBuffers: current,
    start,
    step,
    queue: action => actions.push(action),
    inspect: (gx, gz) => worker.postMessage({ type: 'inspect', epoch, gx, gz }),
    setEnvironment: environment => worker.postMessage({ type: 'env', epoch, ...environment })
  };
}
