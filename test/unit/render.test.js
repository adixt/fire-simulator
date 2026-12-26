import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, FogExp2, Scene, Vector3 } from 'three';
import { createDropRoute } from '../../src/game/air-drop.js';
import { sampleDayCycle } from '../../src/game/day-cycle.js';
import { createAircraft } from '../../src/render/aircraft.js';
import { createBuildingModels } from '../../src/render/building-models.js';
import { createDaylight } from '../../src/render/daylight.js';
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
    sampleHeightWorld: () => 10, playTone: noop
  });
  const route = createDropRoute({ x: -72, z: 90 }, { x: 42, z: -16 });
  plane.spawnAircraftDrop(route, 'retardant');
  plane.update(1);
  assert.equal(actions.length, 0);
  plane.update(10);
  assert.equal(actions.length, route.intervals + 1);
  assert.deepEqual(actions[0], { action: 'retardant', source: 'aircraft', ...worldToGrid(route.start.x, route.start.z), radius: 9, strength: 1 });
  assert.deepEqual(actions.at(-1), { action: 'retardant', source: 'aircraft', ...worldToGrid(route.end.x, route.end.z), radius: 9, strength: 1 });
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

test('a single slow frame triggers telemetry update and lowers auto quality immediately', () => {
  const applied = [];
  const quality = createQualityController(level => applied.push(level));
  assert.equal(quality.tick(2.1), true);
  assert.equal(quality.effective, 'low');
  assert.equal(quality.fps, 0);
  assert.deepEqual(applied, ['low']);
});

test('daylight updates sun position, shader illumination and a warm night glow', () => {
  const scene = new Scene();
  scene.background = new Color();
  scene.fog = new FogExp2();
  const uniforms = {
    uSunDir: { value: new Vector3() },
    uSunLight: { value: new Color() },
    uAmbientLight: { value: new Color() }
  };
  const light = createDaylight(scene, uniforms);
  const sun = scene.children.find(object => object.isDirectionalLight);
  const disk = scene.children.find(object => object.isMesh);
  const base = { windSpeed: 20, windDir: 90, rh: 28 };
  light(sampleDayCycle(0, base, 8), 0);
  const morningPosition = sun.position.clone();
  light(sampleDayCycle(0, base, 12), 0);
  assert.ok(sun.position.y > morningPosition.y);
  assert.ok(uniforms.uSunLight.value.r > 0.5);
  assert.equal(disk.visible, true);
  light(sampleDayCycle(0, base, 12), 0, true);
  assert.equal(disk.visible, false);
  const night = sampleDayCycle(0, base, 0);
  light(night, 0);
  assert.equal(sun.intensity, 0);
  const dark = scene.background.r;
  light(night, 140);
  assert.ok(scene.background.r > dark);
  assert.ok(scene.background.equals(scene.fog.color));
});
