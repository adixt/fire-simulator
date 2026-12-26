import * as THREE from 'three';
import { worldToGrid } from '../world/coordinates.js';

export function createAircraft(scene, { queueAction, spawnSmoke, sampleHeightWorld, playTone }) {
  const aircraftList = [];

  function spawnAircraftDrop(targetX, targetZ, type) {
    const g = new THREE.Group();
    const fusMat = new THREE.MeshStandardMaterial({ color: type === 'retardant' ? 0xe84830 : 0xf4c430, roughness: 0.4 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.4 });
    const fus = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 9.2), fusMat);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.35, 2.2), wingMat);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.3, 1.2), wingMat);
    tail.position.set(0, 0.8, -4.1);
    g.add(fus, wing, tail);

    const angle = Math.atan2(targetX, targetZ) + Math.PI * 0.5;
    const dirX = Math.sin(angle), dirZ = Math.cos(angle);
    const alt = sampleHeightWorld(targetX, targetZ) + 26;

    g.position.set(targetX - dirX * 140, alt, targetZ - dirZ * 140);
    g.lookAt(targetX + dirX * 140, alt, targetZ + dirZ * 140);
    scene.add(g);

    aircraftList.push({
      mesh: g, targetX, targetZ, dirX, dirZ, alt, type,
      dist: -140, droppedCount: 0
    });
    playTone(170, 95, 1.4, 'sawtooth', 0.09);
  }

  function updateAircraft(dt) {
    for (let i = aircraftList.length - 1; i >= 0; i--) {
      const a = aircraftList[i];
      a.dist += 78 * dt;
      const x = a.targetX + a.dirX * a.dist;
      const z = a.targetZ + a.dirZ * a.dist;
      a.mesh.position.set(x, a.alt, z);

      if (a.dist > -18 && a.dist < 22 && a.droppedCount < 7) {
        a.droppedCount++;
        const { gx, gz } = worldToGrid(x, z);
        queueAction({ action: a.type, gx, gz, radius: 9, strength: 1.0 });
        for (let k = 0; k < 10; k++) {
          spawnSmoke(x + (Math.random() - 0.5) * 6, sampleHeightWorld(x, z) + 2, z + (Math.random() - 0.5) * 6, 4.5, true);
        }
        if (a.droppedCount === 2) playTone(900, 220, 0.4, 'sine', 0.08);
      }
      if (a.dist > 170) {
        scene.remove(a.mesh);
        aircraftList.splice(i, 1);
      }
    }
  }

  function clear() {
    for (const { mesh } of aircraftList) scene.remove(mesh);
    aircraftList.length = 0;
  }

  return { spawnAircraftDrop, update: updateAircraft, clear };
}
