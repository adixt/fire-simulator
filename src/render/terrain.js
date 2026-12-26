import * as THREE from 'three';
import { GRID_N, WORLD_SIZE } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { ROCK, SCREE, WETLAND } from '../world/terrain-types.js';
import { createTerrainMaterial } from './terrain-shader.js';

export function createTerrain(scene, sharedUniforms) {
  let terrainMesh = null;

  function build(worldData, sampleHeightWorld) {
    if (terrainMesh) {
      scene.remove(terrainMesh);
      terrainMesh.geometry.dispose();
      terrainMesh.material.dispose();
    }

    const seg = 180;
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const riverAttr = new Float32Array(pos.count);
    const roadAttr = new Float32Array(pos.count);
    const obstacleAttr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      pos.setY(i, sampleHeightWorld(wx, wz));
      const { gx, gz } = worldToGrid(wx, wz);
      const cell = gz * GRID_N + gx;
      riverAttr[i] = worldData.riverMask[cell];
      roadAttr[i] = worldData.roadMask[cell];
      const obstacle = worldData.terrainMask[cell];
      obstacleAttr[i * 3] = Number(obstacle === ROCK);
      obstacleAttr[i * 3 + 1] = Number(obstacle === SCREE);
      obstacleAttr[i * 3 + 2] = Number(obstacle === WETLAND);
    }
    geom.setAttribute('aRiver', new THREE.BufferAttribute(riverAttr, 1));
    geom.setAttribute('aRoad', new THREE.BufferAttribute(roadAttr, 1));
    geom.setAttribute('aObstacles', new THREE.BufferAttribute(obstacleAttr, 3));
    geom.computeVertexNormals();

    terrainMesh = new THREE.Mesh(geom, createTerrainMaterial(sharedUniforms));
    scene.add(terrainMesh);
  }

  return { build, get mesh() { return terrainMesh; } };
}
