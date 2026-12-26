import * as THREE from 'three';
import { GRID_N, HALF_WORLD, TILES_N, WORLD_SIZE } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { ROCK, SCREE, WETLAND } from '../world/terrain-types.js';
import { GLSL_UTILS } from './shaders.js';

export function createTerrain(scene, sharedUniforms) {
  let terrainMesh = null;

  function build(worldData, sampleHeightWorld) {
    if (terrainMesh) {
      scene.remove(terrainMesh);
      terrainMesh.geometry.dispose();
      terrainMesh.material.dispose();
    }

    const seg = 180;
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const riverAttr = new Float32Array(pos.count);
    const roadAttr = new Float32Array(pos.count);
    const obstacleAttr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      pos.setY(i, sampleHeightWorld(wx, wz));
      const { gx, gz } = worldToGrid(wx, wz);
      const cell = gz * GRID_N + gx;
      riverAttr[i] = worldData.riverMask[cell];
      roadAttr[i] = worldData.roadMask[cell];
      const obstacle = worldData.terrainMask[cell];
      obstacleAttr[i * 3] = Number(obstacle === ROCK);
      obstacleAttr[i * 3 + 1] = Number(obstacle === SCREE);
      obstacleAttr[i * 3 + 2] = Number(obstacle === WETLAND);
    }
    geom.setAttribute('aRiver', new THREE.BufferAttribute(riverAttr, 1));
    geom.setAttribute('aRoad', new THREE.BufferAttribute(roadAttr, 1));
    geom.setAttribute('aObstacles', new THREE.BufferAttribute(obstacleAttr, 3));
    geom.computeVertexNormals();

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...sharedUniforms,
        uHalfWorld: { value: HALF_WORLD },
        uWorldSize: { value: WORLD_SIZE },
        uTilesN: { value: TILES_N }
      },
      vertexShader: `
        attribute float aRiver;
        attribute float aRoad;
        attribute vec3 aObstacles;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vRiver;
        varying float vRoad;
        varying vec3 vObstacles;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          vRiver = aRiver;
          vRoad = aRoad;
          vObstacles = aObstacles;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uStateTex;
        uniform sampler2D uCrownTex;
        uniform sampler2D uWindTex;
        uniform sampler2D uTileMaskTex;
        uniform int uViewMode;
        uniform vec3 uSunDir;
        uniform vec3 uSunLight;
        uniform vec3 uAmbientLight;
        uniform float uHalfWorld;
        uniform float uWorldSize;
        uniform float uTilesN;

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vRiver;
        varying float vRoad;
        varying vec3 vObstacles;

        ${GLSL_UTILS}

        void main() {
          vec2 uv = clamp((vWorldPos.xz + uHalfWorld) / uWorldSize, 0.0, 1.0);
          vec4 st = texture2D(uStateTex, uv);
          vec4 cr = texture2D(uCrownTex, uv);
          vec4 wn = texture2D(uWindTex, uv);

          float charred = st.g;
          float moist = st.b;
          float ret = st.a;

          if (uViewMode == 1) {
            gl_FragColor = vec4(flirIronbow(decodeTemperature(st.r, cr.r, cr.b)), 1.0);
            return;
          }

          float slope = 1.0 - clamp(vNormal.y, 0.0, 1.0);
          vec3 grass = vec3(0.16, 0.25, 0.11);
          vec3 dryLitter = vec3(0.29, 0.23, 0.14);
          vec3 rock = vec3(0.32, 0.31, 0.30);
          vec3 col = mix(dryLitter, grass, clamp(moist * 1.6, 0.0, 1.0));
          col = mix(col, rock, smoothstep(0.16, 0.42, slope));

          if (vRiver > 0.45) {
            float wave = sin(vWorldPos.z * 0.65 + uTime * 2.4) * 0.04;
            col = vec3(0.08, 0.26, 0.42) + wave;
          } else {
            float gravel = hash21(floor(vWorldPos.xz * 4.0));
            vec3 roadCol = mix(vec3(0.35, 0.29, 0.22), vec3(0.50, 0.43, 0.34), gravel);
            vec3 outcrop = mix(vec3(0.27, 0.29, 0.34), vec3(0.51, 0.54, 0.58), gravel);
            vec3 scree = mix(vec3(0.27, 0.20, 0.15), vec3(0.46, 0.35, 0.25), gravel);
            float ripple = sin(vWorldPos.x * 0.8 - vWorldPos.z * 0.5 + uTime * 1.5) * 0.025;
            vec3 marsh = mix(vec3(0.06, 0.19, 0.17), vec3(0.14, 0.30, 0.25), gravel) + ripple;
            col = mix(col, outcrop, vObstacles.x);
            col = mix(col, scree, vObstacles.y);
            col = mix(col, marsh, vObstacles.z);
            col = mix(col, roadCol, smoothstep(0.2, 0.75, vRoad));
            col = mix(col, vec3(0.76, 0.14, 0.10), clamp(ret * 0.85, 0.0, 0.85));
            float ashNoise = hash21(floor(vWorldPos.xz * 1.8));
            vec3 charCol = mix(vec3(0.05, 0.045, 0.045), vec3(0.22, 0.21, 0.20), ashNoise * 0.45);
            col = mix(col, charCol, smoothstep(0.08, 0.72, charred));
          }

          float ndl = max(0.0, dot(vNormal, uSunDir));
          col *= uAmbientLight + uSunLight * ndl;

          float pulse = 0.78 + 0.22 * sin(uTime * 5.0 + vWorldPos.x * 0.8 + vWorldPos.z * 0.8);
          vec3 glow = blackbody(st.r * 1.15) * (0.9 + wn.b * 0.9) * pulse;
          col += glow;

          if (uViewMode == 3) {
            float tileActivity = texture2D(uTileMaskTex, uv).r;
            vec2 tileFrac = fract(uv * uTilesN);
            float border = step(0.955, max(tileFrac.x, tileFrac.y)) + step(min(tileFrac.x, tileFrac.y), 0.035);
            vec3 tileCol = tileActivity > 0.5 ? vec3(0.1, 0.92, 1.0) : vec3(0.12, 0.16, 0.25);
            col = mix(col, tileCol, tileActivity > 0.5 ? 0.34 : 0.12);
            col = mix(col, tileActivity > 0.5 ? vec3(0.45, 1.0, 1.0) : vec3(0.35, 0.45, 0.6), clamp(border, 0.0, 1.0) * 0.55);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    terrainMesh = new THREE.Mesh(geom, mat);
    scene.add(terrainMesh);
  }

  return { build, get mesh() { return terrainMesh; } };
}
