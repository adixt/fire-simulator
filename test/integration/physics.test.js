import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { GRID_N, TILES_N } from '../../src/config.js';
import { createMission } from '../../src/game/mission.js';
import { MISSIONS } from '../../src/game/scenarios.js';
import { createSimulationTextures } from '../../src/render/simulation-textures.js';
import { T_AMB } from '../../src/simulation/temperature.js';
import { createWorkerClient } from '../../src/simulation/worker-client.js';
import { generateWorldData } from '../../src/world/generate.js';
import { ROCK, SCREE, WETLAND } from '../../src/world/terrain-types.js';

test('the client transfers worker snapshots to textures and missions and discards an old epoch on reset', async t => {
  const messages = new EventEmitter();
  const fixture = new URL('../fixtures/worker-thread.js', import.meta.url);
  const originalWorker = globalThis.Worker;
  const transfers = [];
  let thread;

  globalThis.Worker = class {
    constructor(url) {
      thread = new Worker(fixture, { workerData: url.href });
      thread.on('message', data => {
        this.onmessage({ data });
        messages.emit(data.type, data);
      });
      thread.on('error', error => this.onerror(error));
    }

    postMessage(data, buffers) {
      thread.postMessage(data, buffers);
      if (buffers) transfers.push(buffers.map(buffer => buffer.byteLength));
    }
  };
  t.after(async () => {
    globalThis.Worker = originalWorker;
    await thread?.terminate();
  });

  const receive = type => once(messages, type, { signal: AbortSignal.timeout(6000) }).then(([message]) => message);
  const run = (type, operation) => {
    const result = receive(type);
    operation();
    return result;
  };
  const mission = createMission();
  mission.start('village');
  const village = { ...MISSIONS.village, initialFires: [] };
  const snapshots = [];
  const alarms = [];
  const inspected = [];
  const client = createWorkerClient({
    onSnapshot(snapshot) {
      textures.upload(snapshot);
      snapshots.push(snapshot);
      alarms.push(mission.recordSnapshot(snapshot));
    },
    onInspect: reading => inspected.push(reading),
    onError: error => messages.emit('error', error)
  });
  const textures = createSimulationTextures(client.initialBuffers);
  const cell = mission.buildingCells[0];
  const gx = cell % GRID_N - 6;
  const gz = Math.floor(cell / GRID_N);

  await run('ready', () => client.start(village, generateWorldData(village)));
  await run('inspectResult', () => client.inspect(gx, gz));
  assert.equal(inspected.at(-1).tg, T_AMB);
  client.setEnvironment({ windSpeed: 38, windDir: 270, rh: 14 });
  client.queue({ action: 'lightning', gx, gz, radius: 2 });
  const fire = await run('snapshot', () => client.step(0.14, mission.buildingCells));
  assert.deepEqual(transfers[0], [0, 0, 0, 0]);
  assert.equal(fire.epoch, 1);
  assert.equal(fire.tileBuf.byteLength, TILES_N * TILES_N);
  assert.ok(fire.stats.activeTiles > 0);
  const offset = (gz * GRID_N + gx) * 4;
  const hot = textures.stateData[offset];
  assert.ok(hot > 0);
  assert.deepEqual(alarms[0], { destroyedIndices: [], newAlerts: 1 });
  assert.equal(mission.buildings[0].hp, 100);

  client.queue({ action: 'water', source: 'aircraft', gx, gz, radius: 1, strength: 1 });
  const drop = await run('snapshot', () => client.step(0.14, mission.buildingCells));
  assert.equal(drop.stats.steamEvents.length, 1);
  assert.ok(drop.stats.steamEvents[0].fraction > 0.6);
  const afterDrop = textures.stateData[offset];
  assert.ok(afterDrop > hot / 2);

  client.queue({ action: 'water', gx, gz, radius: 2, strength: 1 });
  const mop = await run('snapshot', () => client.step(0.14, mission.buildingCells));
  assert.deepEqual(mop.stats.steamEvents, []);
  assert.ok(textures.stateData[offset] < afterDrop / 2);
  assert.equal(drop.stateBuf.byteLength, 4 * GRID_N * GRID_N);

  const stale = receive('snapshot');
  const restarted = receive('ready');
  client.step(0.14, mission.buildingCells);
  client.queue({ action: 'lightning', gx, gz });
  const sandbox = mission.start('sandbox');
  const sandboxWorld = generateWorldData(sandbox);
  client.start(sandbox, sandboxWorld);
  assert.equal((await stale).epoch, 1);
  assert.equal((await restarted).epoch, 2);
  assert.equal(snapshots.length, 3);
  const clean = await run('snapshot', () => client.step(0.14, mission.buildingCells));
  assert.equal(clean.epoch, 2);
  assert.equal(textures.stateData[offset], 0);
  assert.equal(alarms.at(-1).newAlerts, 0);

  for (const terrain of [ROCK, SCREE, WETLAND]) {
    const index = sandboxWorld.terrainMask.indexOf(terrain);
    assert.ok(index >= 0);
    const gx = index % GRID_N;
    const gz = Math.floor(index / GRID_N);
    client.queue({ action: 'lightning', gx, gz, radius: 1 });
    await run('snapshot', () => client.step(0.14, []));
    await run('inspectResult', () => client.inspect(gx, gz));
    const reading = inspected.at(-1);
    assert.equal(reading.terrain, terrain);
    assert.equal(reading.fg, 0);
    assert.equal(reading.tg, T_AMB);
    if (terrain === WETLAND) assert.equal(reading.mg, 1);
  }
});
