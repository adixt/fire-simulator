import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRID_N } from '../../src/config.js';
import { createSnapshotHandler } from '../../src/game/snapshot-effects.js';
import { SURFACE_TEMPERATURE_SPAN, T_AMB } from '../../src/simulation/temperature.js';
import { compassDirection, formatTime } from '../../src/ui/format.js';
import { gridToWorld } from '../../src/world/coordinates.js';
import { sampleGround } from '../../src/world/ground-sample.js';
import { RIVER, ROAD, ROCK } from '../../src/world/terrain-types.js';

test('formatTime and compassDirection format HUD readouts consistently', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(-5), '00:00');
  assert.equal(formatTime(65.9), '01:05');
  assert.equal(formatTime(605), '10:05');

  assert.equal(compassDirection(0), 'N');
  assert.equal(compassDirection(90), 'E');
  assert.equal(compassDirection(135), 'SE');
  assert.equal(compassDirection(359), 'N');
});

test('sampleGround decodes river, road, obstacle and temperature from world textures', () => {
  const size = GRID_N * GRID_N;
  const world = {
    riverMask: new Uint8Array(size),
    roadMask: new Uint8Array(size),
    terrainMask: new Uint8Array(size),
    slopeX: new Float32Array(size),
    slopeZ: new Float32Array(size)
  };
  const textures = {
    stateData: new Uint8Array(size * 4),
    crownData: new Uint8Array(size * 4)
  };

  const cell = (gx, gz) => gz * GRID_N + gx;
  world.riverMask[cell(10, 10)] = 1;
  world.roadMask[cell(20, 20)] = 1;
  world.terrainMask[cell(30, 30)] = ROCK;
  world.slopeX[cell(30, 30)] = 0.3;
  world.slopeZ[cell(30, 30)] = 0.4;
  textures.stateData[cell(30, 30) * 4] = 255;

  const pRiver = gridToWorld(10, 10);
  const pRoad = gridToWorld(20, 20);
  const pRock = gridToWorld(30, 30);

  assert.equal(sampleGround(world, textures, pRiver.x, pRiver.z).terrain, RIVER);
  assert.equal(sampleGround(world, textures, pRoad.x, pRoad.z).terrain, ROAD);
  const rock = sampleGround(world, textures, pRock.x, pRock.z);
  assert.equal(rock.terrain, ROCK);
  assert.ok(Math.abs(rock.slope - 0.5) < 1e-6);
  assert.ok(Math.abs(rock.heat - (T_AMB + SURFACE_TEMPERATURE_SPAN)) < 1e-6);
});

test('createSnapshotHandler routes worker events to layers, HUD, audio and AAR recorder', () => {
  const calls = [];
  const handler = createSnapshotHandler({
    textures: { upload: () => calls.push('upload') },
    mission: {
      elapsed: 12,
      stats: { totalPowerMW: 42 },
      recordSnapshot: snap => snap.missionResult
    },
    layers: {
      particles: {
        spawnSpottingEmber: ev => calls.push(`ember:${ev.gx}`),
        spawnAirDropSteam: ev => calls.push(`steam:${ev.fraction}`)
      },
      forest: { triggerTreeFall: ev => calls.push(`fall:${ev.gx}`) },
      buildings: { markDestroyed: idx => calls.push(`destroy:${idx}`) },
      flames: { update: (_t, _h, q) => calls.push(`flames:${q}`) }
    },
    hud: {
      showDropReport: frac => calls.push(`report:${frac}`),
      showToast: msg => calls.push(`toast:${msg}`)
    },
    playTone: freq => calls.push(`tone:${freq}`),
    quality: { effective: 'low' },
    sampleHeight: () => 5,
    drawMinimap: () => calls.push('minimap'),
    aarRecorder: { record: elapsed => calls.push(`aar:${elapsed}`) },
    captureFrame: () => null
  });

  handler({
    stats: {
      spottingEvents: [{ gx: 7 }],
      fallingEvents: [{ gx: 8 }],
      steamEvents: [{ fraction: 0.4 }, { fraction: 0.8 }]
    },
    missionResult: { destroyedIndices: [2], newAlerts: 1 }
  });

  assert.deepEqual(calls, [
    'upload',
    'ember:7',
    'fall:8',
    'steam:0.4',
    'steam:0.8',
    'report:0.8',
    'destroy:2',
    'toast:⚠️ Obiekt spłonął! Wzmocnij obronę!',
    'tone:420',
    'flames:low',
    'minimap',
    'aar:12'
  ]);
});
