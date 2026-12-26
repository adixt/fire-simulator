import * as THREE from 'three';
import { worldToGrid } from '../world/coordinates.js';

const APPROACH_DISTANCE = 140;
const DEPARTURE_DISTANCE = 148;
const FLIGHT_SPEED = 78;

export function createAircraft(scene, { queueAction, spawnSmoke, sampleHeightWorld, playTone }) {
  const aircraftList = [];

  function spawnAircraftDrop(route, type) {
    const g = new THREE.Group();
    const fusMat = new THREE.MeshStandardMaterial({ color: type === 'retardant' ? 0xe84830 : 0xf4c430, roughness: 0.4 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.4 });
    const fus = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 9.2), fusMat);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.35, 2.2), wingMat);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.3, 1.2), wingMat);
    tail.position.set(0, 0.8, -4.1);
    g.add(fus, wing, tail);

    const { start, length, dirX, dirZ, intervals } = route;
    let highest = sampleHeightWorld(start.x, start.z);
    for (let i = 1; i <= intervals; i++) {
      const distance = length * i / intervals;
      highest = Math.max(highest, sampleHeightWorld(start.x + dirX * distance, start.z + dirZ * distance));
    }
    const alt = highest + 26;
    g.position.set(start.x - dirX * APPROACH_DISTANCE, alt, start.z - dirZ * APPROACH_DISTANCE);
    g.lookAt(start.x, alt, start.z);
    scene.add(g);

    aircraftList.push({
      mesh: g, route, alt, type, dist: -APPROACH_DISTANCE, nextDrop: 0
    });
    playTone(170, 95, 1.4, 'sawtooth', 0.09);
  }

  function updateAircraft(dt) {
    for (let i = aircraftList.length - 1; i >= 0; i--) {
      const a = aircraftList[i];
      const { start, end, length, dirX, dirZ, intervals } = a.route;
      a.dist += FLIGHT_SPEED * dt;
      a.mesh.position.set(start.x + dirX * a.dist, a.alt, start.z + dirZ * a.dist);

      while (a.nextDrop <= intervals && a.dist >= length * a.nextDrop / intervals) {
        const distance = length * a.nextDrop / intervals;
        const x = a.nextDrop === intervals ? end.x : start.x + dirX * distance;
        const z = a.nextDrop === intervals ? end.z : start.z + dirZ * distance;
        dropAt(a.type, x, z);
        if (a.nextDrop === 0) playTone(900, 220, 0.4, 'sine', 0.08);
        a.nextDrop += length > 0 ? 1 : intervals + 1;
      }
      if (a.dist > length + DEPARTURE_DISTANCE) {
        removeAircraft(a.mesh);
        aircraftList.splice(i, 1);
      }
    }
  }

  function dropAt(type, x, z) {
    const { gx, gz } = worldToGrid(x, z);
    queueAction({ action: type, gx, gz, radius: 9, strength: 1.0 });
    const height = sampleHeightWorld(x, z) + 2;
    for (let k = 0; k < 10; k++) {
      spawnSmoke(x + (Math.random() - 0.5) * 6, height, z + (Math.random() - 0.5) * 6, 4.5, true);
    }
  }

  function removeAircraft(mesh) {
    scene.remove(mesh);
    for (const part of mesh.children) part.geometry.dispose();
    for (const material of new Set(mesh.children.map(part => part.material))) material.dispose();
  }

  function clear() {
    for (const { mesh } of aircraftList) removeAircraft(mesh);
    aircraftList.length = 0;
  }

  return { spawnAircraftDrop, update: updateAircraft, clear };
}
