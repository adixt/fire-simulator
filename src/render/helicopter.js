import * as THREE from 'three';
import { HALF_WORLD } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';

export const HELI_SPEED = 52;
export const HELI_DROP_SECONDS = 0.7;
export const HELI_DIP_SECONDS = 2.0;

function buildHelicopterModel() {
  const model = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xd93c2a, roughness: 0.45 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x202730, roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b5066, roughness: 0.2 });
  const bucketMat = new THREE.MeshStandardMaterial({ color: 0xff7b29, roughness: 0.6 });

  function part(geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    model.add(mesh);
    return mesh;
  }

  // Fuselage & cockpit
  part(new THREE.BoxGeometry(1.75, 1.45, 4.2), red, 0, 0, 0.2);
  part(new THREE.BoxGeometry(1.8, 0.35, 3.2), white, 0, -0.35, 0.1);
  part(new THREE.BoxGeometry(1.5, 0.85, 1.2), glass, 0, 0.25, 2.05);

  // Tail boom & stabilizer
  part(new THREE.BoxGeometry(0.45, 0.48, 4.4), red, 0, 0.18, -3.9);
  part(new THREE.BoxGeometry(0.22, 1.25, 0.7), white, 0, 0.55, -5.8);

  // Landing skids
  for (const x of [-0.95, 0.95]) {
    part(new THREE.BoxGeometry(0.14, 0.14, 3.9), dark, x, -1.25, 0.25);
    part(new THREE.BoxGeometry(0.12, 0.65, 0.12), dark, x * 0.8, -0.95, 1.1);
    part(new THREE.BoxGeometry(0.12, 0.65, 0.12), dark, x * 0.8, -0.95, -0.6);
  }

  // Main rotor
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.15, 0.2);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.55, 6), dark);
  mast.position.y = -0.22;
  const blade1 = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.08, 0.28), dark);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 8.8), dark);
  mainRotor.add(mast, blade1, blade2);
  model.add(mainRotor);

  // Tail rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.22, 0.58, -5.8);
  const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.85, 0.18), dark);
  tailRotor.add(tBlade);
  model.add(tailRotor);

  // Hanging Bambi Bucket
  const bucketGroup = new THREE.Group();
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.1, 4), dark);
  cable.position.y = -2.25;
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.42, 0.95, 8), bucketMat);
  bucket.position.y = -3.9;
  bucketGroup.add(cable, bucket);
  model.add(bucketGroup);

  model.userData = { mainRotor, tailRotor, bucket: bucketGroup };
  return model;
}

function disposeObjectTree(root) {
  const materials = new Set();
  root.traverse(obj => {
    if (!obj.isMesh) return;
    obj.geometry.dispose();
    materials.add(obj.material);
  });
  for (const material of materials) material.dispose();
}

export function createHelicopters(scene, {
  queueAction, sampleHeightWorld, playTone, findWaterPoint,
  onDropRelease = () => {}, onDipWater = () => {}
}) {
  const helis = [];
  let limit = 0;

  function setLimit(count = 0) {
    limit = Math.max(0, count);
  }

  function canDispatch(point) {
    if (limit <= 0) return false;
    if (!findWaterPoint(point.x, point.z)) return false;
    return helis.some(h => h.stage === 'ready') || helis.length < limit;
  }

  function pickReadyHeli(point) {
    let best = null;
    let shortest = Infinity;
    for (const h of helis) {
      if (h.stage !== 'ready') continue;
      const d2 = (h.mesh.position.x - point.x) ** 2 + (h.mesh.position.z - point.z) ** 2;
      if (d2 < shortest) {
        shortest = d2;
        best = h;
      }
    }
    return best;
  }

  function spawnPositionNear(point) {
    const edgeX = point.x >= 0 ? HALF_WORLD + 18 : -HALF_WORLD - 18;
    const z = Math.max(-HALF_WORLD * 0.8, Math.min(HALF_WORLD * 0.8, point.z));
    return { x: edgeX, y: sampleHeightWorld(Math.max(-HALF_WORLD, Math.min(HALF_WORLD, edgeX)), z) + 32, z };
  }

  function dispatch(point) {
    if (!canDispatch(point)) return null;
    let heli = pickReadyHeli(point);
    if (!heli) {
      const mesh = buildHelicopterModel();
      const start = spawnPositionNear(point);
      mesh.position.set(start.x, start.y, start.z);
      scene.add(mesh);
      heli = {
        mesh,
        stage: 'approach',
        target: null,
        water: null,
        timer: 0,
        sprayTimer: 0,
        loiterCenter: { x: start.x, z: start.z },
        loiterAngle: 0
      };
      helis.push(heli);
    }
    heli.target = { x: point.x, z: point.z };
    heli.water = null;
    heli.stage = 'approach';
    heli.timer = 0;
    heli.sprayTimer = 0;
    playTone(150, 120, 0.7, 'sawtooth', 0.05);
    return heli;
  }

  function moveToward(heli, tx, ty, tz, dt) {
    const pos = heli.mesh.position;
    const dx = tx - pos.x;
    const dy = ty - pos.y;
    const dz = tz - pos.z;
    const dist = Math.hypot(dx, dy, dz);
    const step = HELI_SPEED * dt;
    if (Math.hypot(dx, dz) > 0.2) {
      heli.mesh.rotation.y = Math.atan2(dx, dz);
    }
    if (dist <= step) {
      pos.set(tx, ty, tz);
      return true;
    }
    const f = step / dist;
    pos.set(pos.x + dx * f, pos.y + dy * f, pos.z + dz * f);
    return false;
  }

  function updateHeli(heli, dt) {
    heli.mesh.userData.mainRotor.rotation.y += dt * 28;
    heli.mesh.userData.tailRotor.rotation.x += dt * 36;

    if (heli.stage === 'approach') {
      const ty = sampleHeightWorld(heli.target.x, heli.target.z) + 14;
      if (moveToward(heli, heli.target.x, ty, heli.target.z, dt)) {
        heli.stage = 'drop';
        heli.timer = HELI_DROP_SECONDS;
        const { gx, gz } = worldToGrid(heli.target.x, heli.target.z);
        queueAction({ action: 'water', source: 'helicopter', gx, gz, radius: 8, strength: 1.35 });
        onDropRelease(heli.mesh.position, { x: 0, z: 0 }, 'water');
        playTone(680, 260, 0.35, 'sine', 0.08);
      }
      return;
    }

    if (heli.stage === 'drop') {
      heli.timer -= dt;
      if (heli.timer <= 0) {
        const water = findWaterPoint(heli.target.x, heli.target.z);
        if (!water) {
          heli.loiterCenter = { x: heli.target.x, z: heli.target.z };
          heli.stage = 'ready';
          return;
        }
        heli.water = water;
        heli.stage = 'to-water';
      }
      return;
    }

    if (heli.stage === 'to-water') {
      const wy = sampleHeightWorld(heli.water.x, heli.water.z) + 6;
      if (moveToward(heli, heli.water.x, wy, heli.water.z, dt)) {
        heli.stage = 'dip';
        heli.timer = HELI_DIP_SECONDS;
        heli.sprayTimer = 0;
      }
      return;
    }

    if (heli.stage === 'dip') {
      heli.timer -= dt;
      heli.sprayTimer -= dt;
      if (heli.sprayTimer <= 0) {
        onDipWater(heli.water);
        heli.sprayTimer = 0.35;
      }
      if (heli.timer <= 0) {
        heli.loiterCenter = { x: heli.water.x, z: heli.water.z };
        heli.loiterAngle = 0;
        heli.stage = 'ready';
      }
      return;
    }

    if (heli.stage === 'ready') {
      heli.loiterAngle += dt * 0.7;
      const lx = heli.loiterCenter.x + Math.cos(heli.loiterAngle) * 18;
      const lz = heli.loiterCenter.z + Math.sin(heli.loiterAngle) * 18;
      const ly = sampleHeightWorld(lx, lz) + 22;
      moveToward(heli, lx, ly, lz, dt);
    }
  }

  function clear() {
    for (const h of helis) {
      scene.remove(h.mesh);
      disposeObjectTree(h.mesh);
    }
    helis.length = 0;
  }

  return {
    setLimit, canDispatch, dispatch, clear,
    update(dt) { for (const h of helis) updateHeli(h, dt); },
    getActiveMarkers() {
      return helis.map(h => ({
        x: h.mesh.position.x,
        z: h.mesh.position.z,
        heading: h.mesh.rotation.y,
        stage: h.stage
      }));
    },
    get fleetStatus() {
      const ready = (limit - helis.length) + helis.filter(h => h.stage === 'ready').length;
      const busy = helis.find(h => h.stage !== 'ready');
      return {
        total: limit,
        ready,
        activeStage: busy ? busy.stage : 'ready'
      };
    }
  };
}
