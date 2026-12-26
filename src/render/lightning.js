import * as THREE from 'three';
import { gridToWorld } from '../world/coordinates.js';
import { mulberry32 } from '../world/random.js';

const FLASH_DURATION = 0.63;
const STEPS = 12;

export function createLightningEffect(scene, sampleHeight) {
  const material = new THREE.LineBasicMaterial({
    color: 0xb9e8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const light = new THREE.PointLight(0xb9ddff, 0, 100, 1.4);
  scene.add(light);
  let bolt;
  let remaining = 0;
  let strikeCount = 0;

  function strike(gx, gz) {
    clear();
    const rand = mulberry32(++strikeCount + gx * 193 + gz * 911);
    const { x, z } = gridToWorld(gx, gz);
    const y = sampleHeight(x, z);
    const points = [new THREE.Vector3(x, y + 0.25, z)];
    for (let i = 1; i <= STEPS; i++) {
      const progress = i / STEPS;
      const spread = 5 + progress * 10;
      points.push(new THREE.Vector3(
        x - progress * 23 + (rand() - 0.5) * spread,
        y + progress * 125,
        z + progress * 15 + (rand() - 0.5) * spread
      ));
    }

    const segments = [];
    for (let i = 1; i <= STEPS; i++) segments.push(points[i - 1], points[i]);
    for (const i of [4, 7, 9]) {
      const from = points[i];
      const direction = i === 7 ? -1 : 1;
      const joint = from.clone().add(new THREE.Vector3(direction * 11, -9, (rand() - 0.5) * 13));
      const tip = joint.clone().add(new THREE.Vector3(direction * 7, -13, (rand() - 0.5) * 12));
      segments.push(from, joint, joint, tip);
    }
    bolt = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(segments), material);
    scene.add(bolt);
    light.position.set(x, y + 14, z);
    remaining = FLASH_DURATION;
    update(0);
  }

  function update(dt) {
    if (!bolt) return;
    remaining -= dt;
    if (remaining <= 0) {
      clear();
      return;
    }
    const strength = remaining / FLASH_DURATION;
    const flicker = 0.60 + 0.40 * Math.abs(Math.cos((FLASH_DURATION - remaining) * 35));
    material.opacity = strength * flicker;
    light.intensity = 140 * strength ** 2 * flicker;
  }

  function clear() {
    if (bolt) {
      scene.remove(bolt);
      bolt.geometry.dispose();
      bolt = undefined;
    }
    light.intensity = 0;
  }

  return { strike, update, clear };
}
