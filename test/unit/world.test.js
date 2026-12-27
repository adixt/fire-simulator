import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRID_N, HALF_WORLD } from '../../src/config.js';
import { MISSIONS, createRandomMission } from '../../src/game/scenarios.js';
import { gridToWorld, sampleHeightWorld, worldToGrid } from '../../src/world/coordinates.js';
import { generateWorldData } from '../../src/world/generate.js';
import { sampleGround } from '../../src/world/ground-sample.js';
import { ROAD, ROCK, SCREE, WETLAND } from '../../src/world/terrain-types.js';

test('cell centres round-trip to their indices and remote positions clamp to the world', () => {
  for (const [gx, gz] of [[0, 0], [112, 78], [GRID_N - 1, GRID_N - 1]]) {
    const { x, z } = gridToWorld(gx, gz);
    assert.deepEqual(worldToGrid(x, z), { gx, gz });
  }
  assert.deepEqual(worldToGrid(-HALF_WORLD * 2, HALF_WORLD * 2), { gx: 0, gz: GRID_N - 1 });
});

test('world generation is repeatable for the same scenario seed', () => {
  const first = generateWorldData(MISSIONS.sandbox);
  const second = generateWorldData(MISSIONS.sandbox);
  assert.deepEqual(first, second);
  const different = generateWorldData({ ...MISSIONS.sandbox, seed: MISSIONS.sandbox.seed + 1 });
  assert.notDeepEqual(first.heightMap, different.heightMap);
});

for (const mission of Object.values(MISSIONS)) {
  test(`${mission.id} keeps roads and obstacles fuel-free and building foundations flat`, () => {
    const world = generateWorldData(mission);
    assert.equal(world.heightMap.length, GRID_N * GRID_N);
    let roads = 0;
    const obstacles = new Set();
    for (let i = 0; i < world.roadMask.length; i++) {
      if (world.terrainMask[i]) {
        obstacles.add(world.terrainMask[i]);
        assert.equal(world.riverMask[i], 0);
        assert.equal(world.roadMask[i], 0);
        assert.equal(world.fuelG[i] + world.fuelU[i] + world.fuelC[i], 0);
      }
      if (!world.roadMask[i]) continue;
      roads++;
      assert.equal(world.riverMask[i], 0);
      assert.equal(world.fuelG[i] + world.fuelU[i] + world.fuelC[i], 0);
    }
    assert.ok(roads > 0);
    assert.deepEqual(obstacles, new Set([ROCK, SCREE, WETLAND]));
    for (const { x, z, type } of mission.buildings) {
      const foundation = [sampleHeightWorld(world, x, z)];
      for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
        foundation.push(sampleHeightWorld(world, x + dx, z + dz));
      }
      assert.ok(Math.max(...foundation) - Math.min(...foundation) < 0.01, type);
    }
  });
}

test('missions generate the configured river bridges sampled as passable road without breaking mask separation', () => {
  const expected = { sandbox: 2, village: 1, canyon: 0, storm: 2, pass: 2, nightwatch: 1 };
  const emptyTextures = {
    stateData: new Uint8Array(GRID_N * GRID_N * 4),
    crownData: new Uint8Array(GRID_N * GRID_N * 4)
  };
  for (const [id, count] of Object.entries(expected)) {
    const world = generateWorldData(MISSIONS[id]);
    assert.equal(world.bridges.length, count, id);
    let bridgeCells = 0;
    for (let i = 0; i < world.bridgeMask.length; i++) {
      if (!world.bridgeMask[i]) continue;
      bridgeCells++;
      assert.equal(world.riverMask[i], 1, id);
      assert.equal(world.roadMask[i], 0, id);
      assert.equal(world.terrainMask[i], 0, id);
      const { x, z } = gridToWorld(i % GRID_N, Math.floor(i / GRID_N));
      assert.equal(sampleGround(world, emptyTextures, x, z).terrain, ROAD, id);
    }
    if (count > 0) assert.ok(bridgeCells > 20, id);
    else assert.equal(bridgeCells, 0, id);
  }
});

test('createRandomMission builds clean terrain masks and flat building foundations', () => {
  const randomMission = createRandomMission(4242);
  const world = generateWorldData(randomMission);
  assert.equal(randomMission.id, 'random');
  assert.equal(randomMission.buildings.length, 4);
  for (const { x, z, type } of randomMission.buildings) {
    const { gx, gz } = worldToGrid(x, z);
    assert.equal(world.riverMask[gz * GRID_N + gx], 0, type);
    const foundation = [sampleHeightWorld(world, x, z)];
    for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
      foundation.push(sampleHeightWorld(world, x + dx, z + dz));
    }
    assert.ok(Math.max(...foundation) - Math.min(...foundation) < 0.01, type);
  }
});
