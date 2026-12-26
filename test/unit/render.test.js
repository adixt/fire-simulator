import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene } from 'three';
import { createDropRoute } from '../../src/game/air-drop.js';
import { createAircraft } from '../../src/render/aircraft.js';
import { createBuildingModels } from '../../src/render/building-models.js';
import { FLIR_MAX, FLIR_MIN, FLIR_STOPS, flirPosition } from '../../src/render/flir-palette.js';
import { createLightningEffect } from '../../src/render/lightning.js';
import { createQualityController } from '../../src/render/quality.js';
import { gridToWorld, worldToGrid } from '../../src/world/coordinates.js';

const noop = () => {};

test('a flight places both ends of a drop even when rendering skips intervening frames', () => {
  const scene = new Scene();
  const actions = [];
  const plane = createAircraft(scene, {
    queueAction: action => actions.push(action),
    spawnSmoke: noop, sampleHeightWorld: () => 10, playTone: noop
  });
  const route = createDropRoute({ x: -72, z: 90 }, { x: 42, z: -16 });
  plane.spawnAircraftDrop(route, 'retardant');
  plane.update(1);
  assert.equal(actions.length, 0);
  plane.update(10);
  assert.equal(actions.length, route.intervals + 1);
  assert.deepEqual(actions[0], { action: 'retardant', ...worldToGrid(route.start.x, route.start.z), radius: 9, strength: 1 });
  assert.deepEqual(actions.at(-1), { action: 'retardant', ...worldToGrid(route.end.x, route.end.z), radius: 9, strength: 1 });
  assert.equal(scene.children.length, 0);
});

test('lightning starts on the selected cell and removes the flash after expiry', () => {
  const scene = new Scene();
  const lightning = createLightningEffect(scene, () => 20);
  const { x, z } = gridToWorld(70, 80);
  lightning.strike(70, 80);
  const bolt = scene.children.find(object => object.isLineSegments);
  const light = scene.children.find(object => object.isPointLight);
  const { position } = bolt.geometry.attributes;
  assert.ok(Math.abs(position.getX(0) - x) < 0.001);
  assert.ok(Math.abs(position.getZ(0) - z) < 0.001);
  assert.ok(light.intensity > 0);
  lightning.update(1);
  assert.equal(light.intensity, 0);
  assert.ok(!scene.children.includes(bolt));
});

test('model types use distinct geometries and FLIR stops fill their full legend range', () => {
  const createModel = createBuildingModels();
  const types = ['cabin', 'sawmill', 'tower', 'tank'];
  const footprints = types.map(type => createModel(type).children.map(mesh => mesh.geometry.type).join(','));
  assert.equal(new Set(footprints).size, types.length);
  assert.equal(FLIR_STOPS[0].temperature, FLIR_MIN);
  assert.equal(FLIR_STOPS.at(-1).temperature, FLIR_MAX);
  assert.equal(flirPosition(FLIR_MIN), 0);
  assert.equal(flirPosition(FLIR_MAX), 100);
});

test('automatic quality lowers rendering cost and respects manual overrides', () => {
  const applied = [];
  const quality = createQualityController(level => applied.push(level));
  for (let frame = 0; frame < 10; frame++) quality.tick(0.05);
  assert.equal(quality.effective, 'low');
  for (let frame = 0; frame < 27; frame++) quality.tick(1 / 60);
  assert.equal(quality.effective, 'medium');
  quality.select('ultra');
  for (let frame = 0; frame < 10; frame++) quality.tick(0.05);
  assert.equal(quality.effective, 'ultra');
  assert.deepEqual(applied, ['low', 'medium', 'ultra']);
});
