import * as THREE from 'three';
import { FLUID_N, HALF_WORLD, WORLD_SIZE } from '../config.js';
import { gridToWorld } from '../world/coordinates.js';

const MAX_SMOKE = 4500;

export function createSmokeParticles(scene) {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SMOKE * 3), 3));
  geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_SMOKE * 3), 3));
  const mat = new THREE.PointsMaterial({
    size: 7.5, vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false
  });
  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  scene.add(points);

  const life = new Float32Array(MAX_SMOKE);
  const vx = new Float32Array(MAX_SMOKE);
  const vy = new Float32Array(MAX_SMOKE);
  const vz = new Float32Array(MAX_SMOKE);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  let cursor = 0;

  function spawnSmoke(wx, wy, wz, speedY, isSteam = false) {
    const idx = cursor;
    cursor = (idx + 1) % MAX_SMOKE;
    const p = points.geometry.attributes.position.array;
    const c = points.geometry.attributes.color.array;
    p[idx * 3] = wx;
    p[idx * 3 + 1] = wy;
    p[idx * 3 + 2] = wz;
    vx[idx] = (Math.random() - 0.5) * 1.5;
    vy[idx] = speedY;
    vz[idx] = (Math.random() - 0.5) * 1.5;
    life[idx] = isSteam ? 2.4 : 4.5 + Math.random() * 3.5;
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

  function update(dt, flameMesh, windData) {
    const sPos = points.geometry.attributes.position.array;
    const emitBudget = Math.min(26, Math.floor(flameMesh.count * 0.08));
    for (let k = 0; k < emitBudget; k++) {
      flameMesh.getMatrixAt((Math.random() * flameMesh.count) | 0, matrix);
      position.setFromMatrixPosition(matrix);
      spawnSmoke(
        position.x + (Math.random() - 0.5) * 2,
        position.y + 3.2,
        position.z + (Math.random() - 0.5) * 2,
        4.5 + Math.random() * 5.0,
        false
      );
    }

    for (let i = 0; i < MAX_SMOKE; i++) {
      if (life[i] <= 0) {
        sPos[i * 3 + 1] = -999;
        continue;
      }
      life[i] -= dt;
      const x = sPos[i * 3];
      const z = sPos[i * 3 + 2];
      const fx = Math.max(0, Math.min(FLUID_N - 1, Math.floor(((x + HALF_WORLD) / WORLD_SIZE) * FLUID_N)));
      const fz = Math.max(0, Math.min(FLUID_N - 1, Math.floor(((z + HALF_WORLD) / WORLD_SIZE) * FLUID_N)));
      const wi = (fz * FLUID_N + fx) * 4;
      const wvx = (windData[wi] / 127.5 - 1.0) * 16;
      const wvz = (windData[wi + 1] / 127.5 - 1.0) * 16;
      const wwz = (windData[wi + 2] / 255) * 14;

      sPos[i * 3] += (wvx + vx[i]) * dt;
      sPos[i * 3 + 1] += (vy[i] + wwz * 0.4) * dt;
      sPos[i * 3 + 2] += (wvz + vz[i]) * dt;
    }
    points.geometry.attributes.position.needsUpdate = true;
    points.geometry.attributes.color.needsUpdate = true;
  }

  function spawnDropCurtain(wx, wy, wz, dirX, dirZ, type) {
    const p = points.geometry.attributes.position.array;
    const c = points.geometry.attributes.color.array;
    const retardant = type === 'retardant';
    for (let i = 0; i < 10; i++) {
      const idx = cursor;
      cursor = (idx + 1) % MAX_SMOKE;
      p[idx * 3] = wx + (Math.random() - 0.5) * 4.5;
      p[idx * 3 + 1] = wy - 1.5 - Math.random() * 2.5;
      p[idx * 3 + 2] = wz + (Math.random() - 0.5) * 4.5;
      vx[idx] = dirX * 5 + (Math.random() - 0.5) * 3;
      vy[idx] = -18 - Math.random() * 7;
      vz[idx] = dirZ * 5 + (Math.random() - 0.5) * 3;
      life[idx] = 1.2;
      c[idx * 3] = retardant ? 0.94 : 0.78;
      c[idx * 3 + 1] = retardant ? 0.22 : 0.94;
      c[idx * 3 + 2] = retardant ? 0.14 : 1.0;
    }
  }

  function spawnWaterSplash(wx, wy, wz, heat = 0) {
    const p = points.geometry.attributes.position.array;
    const c = points.geometry.attributes.color.array;
    for (let i = 0; i < 5; i++) {
      const idx = cursor;
      cursor = (idx + 1) % MAX_SMOKE;
      p[idx * 3] = wx + (Math.random() - 0.5) * 3;
      p[idx * 3 + 1] = wy + 1.0 + Math.random() * 1.5;
      p[idx * 3 + 2] = wz + (Math.random() - 0.5) * 3;
      vx[idx] = (Math.random() - 0.5) * 2.5;
      vy[idx] = 3.5 + Math.random() * 3.5;
      vz[idx] = (Math.random() - 0.5) * 2.5;
      life[idx] = 1.1;
      c[idx * 3] = 0.85;
      c[idx * 3 + 1] = 0.96;
      c[idx * 3 + 2] = 1.0;
    }
    if (heat >= 140) {
      const puffs = Math.min(10, 4 + Math.floor((heat - 140) / 110));
      for (let i = 0; i < puffs; i++) {
        spawnSmoke(
          wx + (Math.random() - 0.5) * 3.5,
          wy + 1.2 + Math.random() * 1.5,
          wz + (Math.random() - 0.5) * 3.5,
          4.2 + Math.random() * 3.5,
          true
        );
      }
    }
  }

  function spawnDirtDust(wx, wy, wz) {
    const p = points.geometry.attributes.position.array;
    const c = points.geometry.attributes.color.array;
    for (let i = 0; i < 3; i++) {
      const idx = cursor;
      cursor = (idx + 1) % MAX_SMOKE;
      p[idx * 3] = wx + (Math.random() - 0.5) * 3.0;
      p[idx * 3 + 1] = wy + 0.6 + Math.random() * 0.8;
      p[idx * 3 + 2] = wz + (Math.random() - 0.5) * 3.0;
      vx[idx] = (Math.random() - 0.5) * 2.0;
      vy[idx] = 1.4 + Math.random() * 1.4;
      vz[idx] = (Math.random() - 0.5) * 2.0;
      life[idx] = 1.2;
      c[idx * 3] = 0.54;
      c[idx * 3 + 1] = 0.41;
      c[idx * 3 + 2] = 0.27;
    }
  }

  return {
    spawnSmoke,
    spawnAirDropSteam,
    spawnDropCurtain,
    spawnWaterSplash,
    spawnDirtDust,
    update,
    clear: () => life.fill(0),
    setVisible: visible => { points.visible = visible; }
  };
}
