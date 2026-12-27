import * as THREE from 'three';
import { CELL_SIZE, HALF_WORLD } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';

const MAX_EMBERS = 1200;

export function createEmberParticles(scene, queueAction) {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_EMBERS * 3), 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffaa33, size: 1.9, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  scene.add(points);

  const life = new Float32Array(MAX_EMBERS);
  const vx = new Float32Array(MAX_EMBERS);
  const vy = new Float32Array(MAX_EMBERS);
  const vz = new Float32Array(MAX_EMBERS);
  const temp = new Float32Array(MAX_EMBERS);
  let cursor = 0;

  function spawnSpottingEmber(ev, sampleHeightWorld) {
    const idx = cursor;
    cursor = (idx + 1) % MAX_EMBERS;
    const wx = -HALF_WORLD + (ev.gx + 0.5) * CELL_SIZE;
    const wz = -HALF_WORLD + (ev.gz + 0.5) * CELL_SIZE;
    const p = points.geometry.attributes.position.array;
    p[idx * 3] = wx;
    p[idx * 3 + 1] = sampleHeightWorld(wx, wz) + 5.5;
    p[idx * 3 + 2] = wz;
    vx[idx] = ev.vx;
    vy[idx] = ev.vy;
    vz[idx] = ev.vz;
    temp[idx] = ev.temp;
    life[idx] = 5.5;
  }

  function update(dt, sampleHeightWorld) {
    const ePos = points.geometry.attributes.position.array;
    for (let i = 0; i < MAX_EMBERS; i++) {
      if (life[i] <= 0) {
        ePos[i * 3 + 1] = -999;
        continue;
      }
      life[i] -= dt;
      vy[i] -= 7.8 * dt;
      temp[i] -= 68 * dt;
      ePos[i * 3] += vx[i] * dt;
      ePos[i * 3 + 1] += vy[i] * dt;
      ePos[i * 3 + 2] += vz[i] * dt;

      const wx = ePos[i * 3];
      const wy = ePos[i * 3 + 1];
      const wz = ePos[i * 3 + 2];
      if (Math.abs(wx) > HALF_WORLD - 2 || Math.abs(wz) > HALF_WORLD - 2) {
        life[i] = 0;
        continue;
      }
      if (wy <= sampleHeightWorld(wx, wz) + 0.4) {
        life[i] = 0;
        if (temp[i] > 340) {
          const { gx, gz } = worldToGrid(wx, wz);
          queueAction({ action: 'ignite', source: 'ember', gx, gz, radius: 1, strength: 0.75 });
        }
      }
    }
    points.geometry.attributes.position.needsUpdate = true;
  }

  return {
    spawnSpottingEmber,
    update,
    clear: () => life.fill(0)
  };
}
