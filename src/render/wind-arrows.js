import * as THREE from 'three';
import { FLUID_N, HALF_WORLD, WORLD_SIZE } from '../config.js';

export function createWindArrows(scene) {
  const arrowGeom = new THREE.ConeGeometry(0.65, 3.4, 4);
  arrowGeom.rotateX(Math.PI * 0.5);
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0x38d9f5, transparent: true, opacity: 0.85 });
  const windArrows = new THREE.InstancedMesh(arrowGeom, arrowMat, 16 * 16);
  windArrows.visible = false;
  scene.add(windArrows);

  function update(windData, sampleHeightWorld) {
    if (windArrows.visible) {
      let idx = 0;
      const dummy = new THREE.Object3D();
      for (let z = 0; z < 16; z++) {
        for (let x = 0; x < 16; x++) {
          const wx = -HALF_WORLD + (x + 0.5) * (WORLD_SIZE / 16);
          const wz = -HALF_WORLD + (z + 0.5) * (WORLD_SIZE / 16);
          const wy = sampleHeightWorld(wx, wz) + 12;
          const fx = Math.floor((x + 0.5) * (FLUID_N / 16));
          const fz = Math.floor((z + 0.5) * (FLUID_N / 16));
          const wi = (fz * FLUID_N + fx) * 4;
          const vx = (windData[wi] / 127.5 - 1.0) * 32;
          const vz = (windData[wi + 1] / 127.5 - 1.0) * 32;
          const wzUp = (windData[wi + 2] / 255) * 26;
          const len = Math.max(0.5, Math.min(2.6, Math.hypot(vx, vz, wzUp) * 0.1));
          dummy.position.set(wx, wy, wz);
          dummy.lookAt(wx + vx, wy + wzUp, wz + vz);
          dummy.scale.set(1, 1, len);
          dummy.updateMatrix();
          windArrows.setMatrixAt(idx++, dummy.matrix);
        }
      }
      windArrows.instanceMatrix.needsUpdate = true;
    }
  }

  return { update, setVisible: visible => { windArrows.visible = visible; } };
}
