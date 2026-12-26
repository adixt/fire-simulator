import * as THREE from 'three';
import { CELL_SIZE, FLUID_N, HALF_WORLD, WORLD_SIZE } from '../config.js';
import { gridToWorld, worldToGrid } from '../world/coordinates.js';

const MAX_SMOKE = 4500;
const MAX_EMBERS = 1200;

export function createParticles(scene, queueAction) {
  const sGeom = new THREE.BufferGeometry();
  const sPos = new Float32Array(MAX_SMOKE * 3);
  const sCol = new Float32Array(MAX_SMOKE * 3);
  sGeom.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeom.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
  const sMat = new THREE.PointsMaterial({
    size: 7.5, vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false
  });
  const smokePoints = new THREE.Points(sGeom, sMat);
  smokePoints.frustumCulled = false;
  scene.add(smokePoints);
  const smokeData = {
    life: new Float32Array(MAX_SMOKE),
    vx: new Float32Array(MAX_SMOKE),
    vy: new Float32Array(MAX_SMOKE),
    vz: new Float32Array(MAX_SMOKE),
    cursor: 0
  };

  const eGeom = new THREE.BufferGeometry();
  const ePos = new Float32Array(MAX_EMBERS * 3);
  eGeom.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  const eMat = new THREE.PointsMaterial({
    color: 0xffaa33, size: 1.9, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const emberPoints = new THREE.Points(eGeom, eMat);
  emberPoints.frustumCulled = false;
  scene.add(emberPoints);
  const emberData = {
    life: new Float32Array(MAX_EMBERS),
    vx: new Float32Array(MAX_EMBERS),
    vy: new Float32Array(MAX_EMBERS),
    vz: new Float32Array(MAX_EMBERS),
    temp: new Float32Array(MAX_EMBERS),
    cursor: 0
  };

  function spawnSmoke(wx, wy, wz, vy, isSteam = false) {
    const idx = smokeData.cursor;
    smokeData.cursor = (idx + 1) % MAX_SMOKE;
    const p = smokePoints.geometry.attributes.position.array;
    const c = smokePoints.geometry.attributes.color.array;
    p[idx * 3] = wx; p[idx * 3 + 1] = wy; p[idx * 3 + 2] = wz;
    smokeData.vx[idx] = (Math.random() - 0.5) * 1.5;
    smokeData.vy[idx] = vy;
    smokeData.vz[idx] = (Math.random() - 0.5) * 1.5;
    smokeData.life[idx] = isSteam ? 2.4 : 4.5 + Math.random() * 3.5;
    const g = isSteam ? 0.92 : 0.16 + Math.random() * 0.16;
    c[idx * 3] = isSteam ? 0.94 : g * 1.15;
    c[idx * 3 + 1] = isSteam ? 0.96 : g;
    c[idx * 3 + 2] = isSteam ? 1.0 : g * 0.95;
  }

  function spawnAirDropSteam({ gx, gz, fraction }, sampleHeight) {
    const { x, z } = gridToWorld(gx, gz);
    const ground = sampleHeight(x, z);
    const spread = 2 + fraction * 10;
    const count = 3 + Math.round(fraction * 35);
    for (let i = 0; i < count; i++) {
      const offsetX = (Math.random() - 0.5) * spread * 2;
      const offsetZ = (Math.random() - 0.5) * spread * 2;
      const height = ground + 2 + fraction * (3 + Math.random() * 14);
      spawnSmoke(x + offsetX, height, z + offsetZ, 4.5 + fraction * 8, true);
    }
  }

  function spawnSpottingEmber(ev, sampleHeightWorld) {
    const idx = emberData.cursor;
    emberData.cursor = (idx + 1) % MAX_EMBERS;
    const wx = -HALF_WORLD + (ev.gx + 0.5) * CELL_SIZE;
    const wz = -HALF_WORLD + (ev.gz + 0.5) * CELL_SIZE;
    const wy = sampleHeightWorld(wx, wz) + 5.5;
    const p = emberPoints.geometry.attributes.position.array;
    p[idx * 3] = wx; p[idx * 3 + 1] = wy; p[idx * 3 + 2] = wz;
    emberData.vx[idx] = ev.vx;
    emberData.vy[idx] = ev.vy;
    emberData.vz[idx] = ev.vz;
    emberData.temp[idx] = ev.temp;
    emberData.life[idx] = 6.5;
  }

  function update(dt, flameMesh, windData, sampleHeightWorld) {
    const sPos = smokePoints.geometry.attributes.position.array;
    const emitBudget = Math.min(26, Math.floor(flameMesh.count * 0.08));
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    for (let k = 0; k < emitBudget; k++) {
      const fi = (Math.random() * flameMesh.count) | 0;
      flameMesh.getMatrixAt(fi, m);
      v.setFromMatrixPosition(m);
      spawnSmoke(v.x + (Math.random() - 0.5) * 2, v.y + 3.2, v.z + (Math.random() - 0.5) * 2, 4.5 + Math.random() * 5.0, false);
    }

    for (let i = 0; i < MAX_SMOKE; i++) {
      if (smokeData.life[i] <= 0) { sPos[i * 3 + 1] = -999; continue; }
      smokeData.life[i] -= dt;
      const x = sPos[i * 3], z = sPos[i * 3 + 2];
      const fx = Math.max(0, Math.min(FLUID_N - 1, Math.floor(((x + HALF_WORLD) / WORLD_SIZE) * FLUID_N)));
      const fz = Math.max(0, Math.min(FLUID_N - 1, Math.floor(((z + HALF_WORLD) / WORLD_SIZE) * FLUID_N)));
      const wi = (fz * FLUID_N + fx) * 4;
      const wvx = (windData[wi] / 127.5 - 1.0) * 16;
      const wvz = (windData[wi + 1] / 127.5 - 1.0) * 16;
      const wwz = (windData[wi + 2] / 255) * 14;

      sPos[i * 3] += (wvx + smokeData.vx[i]) * dt;
      sPos[i * 3 + 1] += (smokeData.vy[i] + wwz * 0.4) * dt;
      sPos[i * 3 + 2] += (wvz + smokeData.vz[i]) * dt;
    }
    smokePoints.geometry.attributes.position.needsUpdate = true;
    smokePoints.geometry.attributes.color.needsUpdate = true;

    const ePos = emberPoints.geometry.attributes.position.array;
    for (let i = 0; i < MAX_EMBERS; i++) {
      if (emberData.life[i] <= 0) { ePos[i * 3 + 1] = -999; continue; }
      emberData.life[i] -= dt;
      emberData.vy[i] -= 4.2 * dt;
      emberData.temp[i] -= 52 * dt;
      ePos[i * 3] += emberData.vx[i] * dt;
      ePos[i * 3 + 1] += emberData.vy[i] * dt;
      ePos[i * 3 + 2] += emberData.vz[i] * dt;

      const wx = ePos[i * 3], wy = ePos[i * 3 + 1], wz = ePos[i * 3 + 2];
      if (Math.abs(wx) > HALF_WORLD - 2 || Math.abs(wz) > HALF_WORLD - 2) {
        emberData.life[i] = 0;
        continue;
      }
      const groundY = sampleHeightWorld(wx, wz);
      if (wy <= groundY + 0.4) {
        emberData.life[i] = 0;
        if (emberData.temp[i] > 320) {
          const { gx, gz } = worldToGrid(wx, wz);
          queueAction({ action: 'ignite', gx, gz, radius: 2, strength: 0.7 });
        }
      }
    }
    emberPoints.geometry.attributes.position.needsUpdate = true;
  }

  function clear() {
    smokeData.life.fill(0);
    emberData.life.fill(0);
  }

  return {
    spawnSmoke, spawnAirDropSteam, spawnSpottingEmber, update, clear,
    setSmokeVisible: visible => { smokePoints.visible = visible; }
  };
}
