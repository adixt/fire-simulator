import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, FogExp2, Scene, Vector3 } from 'three';
import { createDropRoute } from '../../src/game/air-drop.js';
import { sampleDayCycle } from '../../src/game/day-cycle.js';
import { createAircraft } from '../../src/render/aircraft.js';
import { createBuildingModels } from '../../src/render/building-models.js';
import { createDaylight } from '../../src/render/daylight.js';
import { createEmberParticles } from '../../src/render/ember-particles.js';
import { createFlames } from '../../src/render/flames.js';
import { FLIR_MAX, FLIR_MIN, FLIR_STOPS, flirPosition } from '../../src/render/flir-palette.js';
import { createGroundVehicles } from '../../src/render/ground-vehicles.js';
import { createHelicopters } from '../../src/render/helicopter.js';
import { createLightningEffect } from '../../src/render/lightning.js';
import { createQualityController } from '../../src/render/quality.js';
import { createRain } from '../../src/render/rain.js';
import { createSmokeParticles } from '../../src/render/smoke-particles.js';
import { createUnitOverlays } from '../../src/render/unit-overlays.js';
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

test('aircraft and helicopters expose active minimap markers and clear them properly', () => {
  const scene = new Scene();
  const aircraft = createAircraft(scene, {
    queueAction: noop, sampleHeightWorld: () => 5, playTone: noop
  });
  const route = createDropRoute({ x: -20, z: 0 }, { x: 20, z: 0 });
  aircraft.spawnAircraftDrop(route, 'retardant');
  const planeMarkers = aircraft.getActiveMarkers();
  assert.equal(planeMarkers.length, 1);
  assert.equal(planeMarkers[0].type, 'retardant');
  assert.ok(Number.isFinite(planeMarkers[0].x) && Number.isFinite(planeMarkers[0].z));
  assert.ok(Number.isFinite(planeMarkers[0].dirX) && Number.isFinite(planeMarkers[0].dirZ));
  aircraft.clear();
  assert.deepEqual(aircraft.getActiveMarkers(), []);

  const helis = createHelicopters(scene, {
    queueAction: noop, sampleHeightWorld: () => 5, playTone: noop,
    findWaterPoint: () => ({ x: 40, z: 0 })
  });
  helis.setLimit(1);
  helis.dispatch({ x: 0, z: 0 });
  const heliMarkers = helis.getActiveMarkers();
  assert.equal(heliMarkers.length, 1);
  assert.equal(heliMarkers[0].stage, 'approach');
  assert.ok(Number.isFinite(heliMarkers[0].x) && Number.isFinite(heliMarkers[0].z));
  helis.clear();
  assert.deepEqual(helis.getActiveMarkers(), []);
});

test('ground vehicles expose pickable 3D meshes tagged with unitId and clean up on removal', () => {
  const scene = new Scene();
  const vehicles = createGroundVehicles(scene, () => 4);
  const units = new Map([
    ['truck-1', { id: 'truck-1', tool: 'truck', x: 10, z: 5, heading: 0, status: 'defending', sprayTarget: null }],
    ['firebreak-1', { id: 'firebreak-1', tool: 'firebreak', x: -12, z: 8, heading: 1, status: 'working', sprayTarget: null }]
  ]);
  vehicles.update(units);
  const pickables = vehicles.getPickables();
  assert.equal(pickables.length, 2);
  const ids = pickables.map(mesh => mesh.userData.unitId);
  assert.deepEqual(ids.sort(), ['firebreak-1', 'truck-1']);
  for (const mesh of pickables) {
    assert.ok(mesh.children.every(part => part.userData.unitId === mesh.userData.unitId));
  }
  units.delete('truck-1');
  vehicles.update(units);
  assert.deepEqual(vehicles.getPickables().map(mesh => mesh.userData.unitId), ['firebreak-1']);
  vehicles.clear();
  assert.deepEqual(vehicles.getPickables(), []);
});

test('rain effect hides when dry, animates drops under wind when raining and respects FLIR visibility', () => {
  const scene = new Scene();
  const rain = createRain(scene);
  assert.equal(rain.mesh.visible, false);
  rain.update(0.1, 0, 20, 90);
  assert.equal(rain.mesh.visible, false);

  rain.update(0.1, 0.8, 36, 90, { x: 10, z: -10 });
  assert.equal(rain.mesh.visible, true);
  assert.ok(rain.mesh.geometry.drawRange.count > 0);
  const pos = rain.mesh.geometry.attributes.position.array;
  const y0 = pos[1];
  const x0 = pos[0];
  rain.update(0.1, 0.8, 36, 90, { x: 10, z: -10 });
  assert.notEqual(pos[1], y0);
  assert.notEqual(pos[0], x0);

  rain.setVisible(false);
  rain.update(0.1, 0.8, 36, 90);
  assert.equal(rain.mesh.visible, false);
  rain.setVisible(true);
  rain.update(0.1, 0.8, 36, 90);
  assert.equal(rain.mesh.visible, true);
  rain.clear();
  assert.equal(rain.mesh.visible, false);
});

test('spotting embers land within their lifetime and ignite dry ground only while hot', () => {
  const scene = new Scene();
  const actions = [];
  const embers = createEmberParticles(scene, action => actions.push(action));
  const flatHeight = () => 5;

  embers.spawnSpottingEmber({ gx: 100, gz: 100, vx: 9, vy: 9, vz: 0, temp: 760 }, flatHeight);
  for (let i = 0; i < 60; i++) embers.update(0.1, flatHeight);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].action, 'ignite');
  assert.equal(actions[0].source, 'ember');
  assert.equal(actions[0].radius, 1);
  assert.equal(actions[0].strength, 0.75);
  assert.ok(actions[0].gx > 100);

  actions.length = 0;
  embers.spawnSpottingEmber({ gx: 100, gz: 100, vx: 8, vy: 9, vz: 0, temp: 420 }, flatHeight);
  for (let i = 0; i < 60; i++) embers.update(0.1, flatHeight);
  assert.equal(actions.length, 0);
});

test('unit overlays render queued route segments and water splash emits extra steam on hot fire', () => {
  const scene = new Scene();
  const overlays = createUnitOverlays(scene, () => 4);
  const units = new Map([
    ['truck-1', {
      id: 'truck-1', tool: 'truck', x: 0, z: 0, status: 'defending',
      path: null, next: 0,
      queuedOrders: [{ path: [{ x: 10, z: 0 }, { x: 20, z: 0 }], workStart: 0 }]
    }]
  ]);
  overlays.update(units, 'truck-1', null);
  const lines = scene.children.filter(obj => obj.isLine && !obj.isLineLoop && obj.visible);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].geometry.drawRange.count, 3);
  const initialGeom = lines[0].geometry;
  units.get('truck-1').x = 2;
  overlays.update(units, 'truck-1', null);
  assert.equal(lines[0].geometry, initialGeom);
  overlays.clear();

  const smokeScene = new Scene();
  const smoke = createSmokeParticles(smokeScene);
  const pts = smokeScene.children[0];
  smoke.spawnWaterSplash(0, 5, 0, 480);
  const colors = pts.geometry.attributes.color.array;
  let active = 0;
  for (let i = 0; i < 40; i++) {
    if (colors[i * 3] > 0.8) active++;
  }
  assert.ok(active >= 10, `expected splash + hot steam puffs >= 10, got ${active}`);
});

test('flames skip sleeping tiles and ground vehicles animate water foam droplets without changing pickables', () => {
  const flameScene = new Scene();
  const uniforms = { uTime: { value: 0 }, uViewMode: { value: 0 } };
  const flames = createFlames(flameScene, uniforms);
  const N = 224;
  const TILES = 14;
  const stateData = new Uint8Array(N * N * 4);
  const crownData = new Uint8Array(N * N * 4);
  const windData = new Uint8Array(80 * 80 * 4).fill(127);
  const tileMaskData = new Uint8Array(TILES * TILES);

  // Hot cell inside tile (1, 1) -> gx=24, gz=24 (aligned with stride=2 and stride=3)
  stateData[(24 * N + 24) * 4] = 200;
  flames.update({ stateData, crownData, windData, tileMaskData }, () => 5, 'medium');
  assert.equal(flames.mesh.count, 0);

  tileMaskData[1 * TILES + 1] = 255;
  flames.update({ stateData, crownData, windData, tileMaskData }, () => 5, 'medium');
  assert.ok(flames.mesh.count >= 1);

  // Under huge fire (> 40 active tiles), southern active tile still gets flame instances
  for (let t = 0; t < 45; t++) tileMaskData[t] = 255;
  tileMaskData[12 * TILES + 12] = 255;
  stateData[(198 * N + 198) * 4] = 220;
  flames.update({ stateData, crownData, windData, tileMaskData }, () => 5, 'medium');
  assert.ok(flames.mesh.count >= 2);

  // Ground vehicle foam droplets animate along spray arc while pickables stay intact
  const vScene = new Scene();
  const vehicles = createGroundVehicles(vScene, () => 4);
  const units = new Map([
    ['truck-1', {
      id: 'truck-1', tool: 'truck', x: 0, z: 0, heading: 0, status: 'defending',
      sprayTarget: { x: 14, z: 0, timer: 0.5 }
    }],
    ['firebreak-1', {
      id: 'firebreak-1', tool: 'firebreak', x: -10, z: 0, heading: 0, status: 'working',
      sprayTarget: null
    }]
  ]);
  vehicles.update(units, 0);
  const dropletObj = vScene.children.find(obj => obj.isPoints);
  assert.ok(dropletObj && dropletObj.visible);
  const x0 = dropletObj.geometry.attributes.position.array[0];
  vehicles.update(units, 0.25);
  assert.notEqual(dropletObj.geometry.attributes.position.array[0], x0);
  assert.equal(vehicles.getPickables().length, 2);

  units.get('truck-1').sprayTarget = null;
  vehicles.update(units, 0.5);
  assert.equal(dropletObj.visible, false);

  const dustScene = new Scene();
  const dust = createSmokeParticles(dustScene);
  dust.spawnDirtDust(0, 5, 0);
  assert.ok(dustScene.children[0].geometry.attributes.color.array[0] > 0.4);
});
