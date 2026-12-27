import * as THREE from 'three';
import { GRID_N, WORLD_SIZE } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { mulberry32 } from '../world/random.js';
import { createTreeMaterial } from './forest-shader.js';

const treeBudget = level => (level === 'low' ? 3600 : level === 'medium' ? 5800 : 8600);

export function createForest(scene, sharedUniforms, queueAction) {
  let trunkInstanced = null;
  let crownInstanced = null;
  let treeMeta = [];
  let fallingTrees = [];

  function setQuality(effectiveQuality) {
    if (!trunkInstanced || !crownInstanced) return;
    const visible = Math.min(treeMeta.length, treeBudget(effectiveQuality));
    trunkInstanced.count = visible;
    crownInstanced.count = visible;
  }

  function disposeMeshes() {
    for (const mesh of [trunkInstanced, crownInstanced]) {
      if (!mesh) continue;
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  function build(currentMission, worldData, sampleHeightWorld, effectiveQuality) {
    disposeMeshes();
    const maxTrees = treeBudget(effectiveQuality);
    const rand = mulberry32(currentMission.seed + 444);

    treeMeta = [];
    fallingTrees = [];

    for (let attempt = 0; attempt < maxTrees * 1.55 && treeMeta.length < maxTrees; attempt++) {
      const wx = (rand() - 0.5) * (WORLD_SIZE - 8);
      const wz = (rand() - 0.5) * (WORLD_SIZE - 8);
      const { gx, gz } = worldToGrid(wx, wz);
      const idx = gz * GRID_N + gx;
      if (worldData.riverMask[idx] || worldData.roadMask[idx] || worldData.terrainMask[idx]) continue;

      if (currentMission.buildings.some(b => Math.hypot(wx - b.x, wz - b.z) < 7.5)) continue;

      const wy = sampleHeightWorld(wx, wz);
      const sp = worldData.speciesMap[idx];
      const scale = (0.72 + rand() * 0.68) * (sp === 1 ? 1.08 : 1.0);
      treeMeta.push({ wx, wy, wz, gx, gz, idx, sp, scale, rotY: rand() * Math.PI * 2, fallen: false, fallAngle: 0, fallDir: 0 });
    }

    const count = treeMeta.length;
    const trunkGeom = new THREE.CylinderGeometry(0.16, 0.34, 4.4, 5);
    trunkGeom.translate(0, 2.2, 0);

    const crownGeom = new THREE.ConeGeometry(2.1, 6.2, 6);
    crownGeom.translate(0, 5.8, 0);

    const speciesArr = new Float32Array(count);
    const posArr = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      speciesArr[i] = treeMeta[i].sp;
      posArr[i * 2] = treeMeta[i].wx;
      posArr[i * 2 + 1] = treeMeta[i].wz;
    }

    trunkGeom.setAttribute('aSpecies', new THREE.InstancedBufferAttribute(speciesArr, 1));
    trunkGeom.setAttribute('aTreeXZ', new THREE.InstancedBufferAttribute(posArr, 2));
    crownGeom.setAttribute('aSpecies', new THREE.InstancedBufferAttribute(speciesArr, 1));
    crownGeom.setAttribute('aTreeXZ', new THREE.InstancedBufferAttribute(posArr, 2));

    trunkInstanced = new THREE.InstancedMesh(trunkGeom, createTreeMaterial(sharedUniforms, false), count);
    crownInstanced = new THREE.InstancedMesh(crownGeom, createTreeMaterial(sharedUniforms, true), count);

    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const t = treeMeta[i];
      dummy.position.set(t.wx, t.wy - 0.2, t.wz);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunkInstanced.setMatrixAt(i, dummy.matrix);
      crownInstanced.setMatrixAt(i, dummy.matrix);
    }
    trunkInstanced.instanceMatrix.needsUpdate = true;
    crownInstanced.instanceMatrix.needsUpdate = true;
    scene.add(trunkInstanced, crownInstanced);
  }

  function triggerTreeFall(ev) {
    for (let i = 0; i < treeMeta.length; i++) {
      const t = treeMeta[i];
      if (!t.fallen && Math.abs(t.gx - ev.gx) <= 2 && Math.abs(t.gz - ev.gz) <= 2) {
        t.fallen = true;
        t.fallDir = Math.atan2(ev.vx, ev.vz);
        fallingTrees.push(i);
        break;
      }
    }
  }

  function update(dt) {
    if (!fallingTrees.length || !trunkInstanced) return;
    const dummy = new THREE.Object3D();
    for (let k = fallingTrees.length - 1; k >= 0; k--) {
      const ti = fallingTrees[k];
      const t = treeMeta[ti];
      t.fallAngle = Math.min(Math.PI * 0.48, t.fallAngle + dt * (0.6 + t.fallAngle * 1.9));
      dummy.position.set(t.wx, t.wy - 0.2, t.wz);
      dummy.rotation.set(Math.cos(t.fallDir) * t.fallAngle, t.rotY, -Math.sin(t.fallDir) * t.fallAngle);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunkInstanced.setMatrixAt(ti, dummy.matrix);
      crownInstanced.setMatrixAt(ti, dummy.matrix);
      if (t.fallAngle >= Math.PI * 0.475) {
        const tipX = t.wx + Math.sin(t.fallDir) * 5 * t.scale;
        const tipZ = t.wz + Math.cos(t.fallDir) * 5 * t.scale;
        const { gx, gz } = worldToGrid(tipX, tipZ);
        queueAction({ action: 'ignite', source: 'treefall', gx, gz, radius: 1, strength: 0.65 });
        fallingTrees.splice(k, 1);
      }
    }
    trunkInstanced.instanceMatrix.needsUpdate = true;
    crownInstanced.instanceMatrix.needsUpdate = true;
  }

  return { build, update, triggerTreeFall, setQuality };
}
