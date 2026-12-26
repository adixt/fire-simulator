import * as THREE from 'three';
import { GRID_N, HALF_WORLD, WORLD_SIZE } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { mulberry32 } from '../world/random.js';
import { GLSL_UTILS } from './shaders.js';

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

  function build(currentMission, worldData, sampleHeightWorld, effectiveQuality) {
    if (trunkInstanced) { scene.remove(trunkInstanced); trunkInstanced.geometry.dispose(); trunkInstanced.material.dispose(); }
    if (crownInstanced) { scene.remove(crownInstanced); crownInstanced.geometry.dispose(); crownInstanced.material.dispose(); }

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

      let nearB = false;
      for (const b of currentMission.buildings) {
        if (Math.hypot(wx - b.x, wz - b.z) < 7.5) { nearB = true; break; }
      }
      if (nearB) continue;

      const wy = sampleHeightWorld(wx, wz);
      const sp = worldData.speciesMap[idx];
      const scale = (0.72 + rand() * 0.68) * (sp === 1 ? 1.08 : 1.0);
      treeMeta.push({
        wx, wy, wz, gx, gz, idx, sp, scale,
        rotY: rand() * Math.PI * 2,
        fallen: false,
        fallAngle: 0,
        fallDir: 0
      });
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

    const makeTreeMat = (isCrown) => new THREE.ShaderMaterial({
      uniforms: {
        ...sharedUniforms,
        uHalfWorld: { value: HALF_WORLD },
        uWorldSize: { value: WORLD_SIZE },
        uIsCrown: { value: isCrown ? 1.0 : 0.0 }
      },
      vertexShader: `
        attribute float aSpecies;
        attribute vec2 aTreeXZ;
        uniform float uTime;
        uniform sampler2D uStateTex;
        uniform sampler2D uCrownTex;
        uniform sampler2D uWindTex;
        uniform float uHalfWorld;
        uniform float uWorldSize;
        uniform float uIsCrown;

        varying float vSpecies;
        varying vec2 vUV;
        varying vec3 vNormal;
        varying float vLocalY;

        void main() {
          vSpecies = aSpecies;
          vLocalY = position.y;
          vUV = clamp((aTreeXZ + uHalfWorld) / uWorldSize, 0.0, 1.0);

          vec4 cr = texture2D(uCrownTex, vUV);
          vec4 wn = texture2D(uWindTex, vUV);

          vec3 p = position;
          if (uIsCrown > 0.5) {
            float fuelScale = clamp(cr.g * 1.12, 0.02, 1.0);
            p.xz *= mix(0.28, 1.0, fuelScale);
            p.y = mix(3.4, p.y, fuelScale);
            if (aSpecies > 0.5 && aSpecies < 1.5) {
              p.xz *= 1.32;
              p.y *= 0.86;
            }
          }

          vec2 wind = (wn.rg * 2.0 - 1.0) * 1.8;
          float sway = (p.y * p.y) * 0.018 * (0.65 + 0.35 * sin(uTime * 3.1 + aTreeXZ.x * 0.25 + aTreeXZ.y * 0.25));
          p.x += wind.x * sway;
          p.z += wind.y * sway;

          vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uStateTex;
        uniform sampler2D uCrownTex;
        uniform sampler2D uWindTex;
        uniform int uViewMode;
        uniform vec3 uSunDir;
        uniform vec3 uSunLight;
        uniform vec3 uAmbientLight;
        uniform float uIsCrown;

        varying float vSpecies;
        varying vec2 vUV;
        varying vec3 vNormal;
        varying float vLocalY;

        ${GLSL_UTILS}

        void main() {
          vec4 st = texture2D(uStateTex, vUV);
          vec4 cr = texture2D(uCrownTex, vUV);
          vec4 wn = texture2D(uWindTex, vUV);

          float temp = uIsCrown > 0.5 ? cr.r : st.r;
          float charred = st.g;
          float fuelC = cr.g;

          if (uIsCrown > 0.5 && fuelC < 0.06) discard;

          if (uViewMode == 1) {
            float thermal = uIsCrown > 0.5 ? decodeTemperature(0.0, cr.r, 0.0) : decodeTemperature(st.r, 0.0, cr.b);
            gl_FragColor = vec4(flirIronbow(thermal), 1.0);
            return;
          }

          vec3 baseCol;
          if (uIsCrown > 0.5) {
            if (vSpecies < 0.5) baseCol = vec3(0.09, 0.24, 0.11);
            else if (vSpecies < 1.5) baseCol = vec3(0.16, 0.31, 0.10);
            else baseCol = vec3(0.32, 0.24, 0.15);
            baseCol = mix(baseCol, vec3(0.42, 0.24, 0.08), smoothstep(0.08, 0.28, temp));
          } else {
            baseCol = vSpecies > 1.5 ? vec3(0.28, 0.24, 0.20) : vec3(0.24, 0.17, 0.12);
          }

          baseCol = mix(baseCol, vec3(0.75, 0.16, 0.12), st.a * 0.7);
          baseCol = mix(baseCol, vec3(0.04, 0.04, 0.045), smoothstep(0.12, 0.72, charred));

          float ndl = max(0.0, dot(normalize(vNormal), uSunDir));
          vec3 col = baseCol * (uAmbientLight + uSunLight * ndl);

          float crack = smoothstep(0.25, 0.9, sin(vLocalY * 7.5 + vUV.x * 180.0) * 0.5 + 0.5);
          float windFan = 0.75 + length(wn.rg * 2.0 - 1.0) * 0.9;
          col += blackbody(temp * 1.25) * mix(0.65, 1.25, crack) * windFan;

          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    trunkInstanced = new THREE.InstancedMesh(trunkGeom, makeTreeMat(false), count);
    crownInstanced = new THREE.InstancedMesh(crownGeom, makeTreeMat(true), count);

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
    if (fallingTrees.length && trunkInstanced) {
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
          queueAction({ action: 'ignite', gx, gz, radius: 2, strength: 0.65 });
          fallingTrees.splice(k, 1);
        }
      }
      trunkInstanced.instanceMatrix.needsUpdate = true;
      crownInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  return { build, update, triggerTreeFall, setQuality };
}
