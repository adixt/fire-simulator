import * as THREE from 'three';
import { GRID_N, HALF_WORLD, TILES_N, WORLD_SIZE } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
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
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      pos.setY(i, sampleHeightWorld(wx, wz));
      const { gx, gz } = worldToGrid(wx, wz);
      riverAttr[i] = worldData.riverMask[gz * GRID_N + gx];
    }
    geom.setAttribute('aRiver', new THREE.BufferAttribute(riverAttr, 1));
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
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vRiver;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          vRiver = aRiver;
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
        uniform float uHalfWorld;
        uniform float uWorldSize;
        uniform float uTilesN;

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vRiver;

        ${GLSL_UTILS}

        void main() {
          vec2 uv = clamp((vWorldPos.xz + uHalfWorld) / uWorldSize, 0.0, 1.0);
          vec4 st = texture2D(uStateTex, uv);
          vec4 cr = texture2D(uCrownTex, uv);
          vec4 wn = texture2D(uWindTex, uv);

          float temp = max(st.r, cr.r * 0.85);
          float charred = st.g;
          float moist = st.b;
          float ret = st.a;

          if (uViewMode == 1) {
            float flirT = clamp(temp * 1.35 + (vRiver > 0.5 ? -0.06 : 0.04), 0.0, 1.0);
            vec3 col = flirIronbow(flirT);
            float contour = smoothstep(0.93, 0.99, abs(sin(vWorldPos.y * 1.15)));
            col = mix(col, vec3(0.25, 0.4, 0.55), contour * 0.2);
            gl_FragColor = vec4(col, 1.0);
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
            col = mix(col, vec3(0.76, 0.14, 0.10), clamp(ret * 0.85, 0.0, 0.85));
            float ashNoise = hash21(floor(vWorldPos.xz * 1.8));
            vec3 charCol = mix(vec3(0.05, 0.045, 0.045), vec3(0.22, 0.21, 0.20), ashNoise * 0.45);
            col = mix(col, charCol, smoothstep(0.08, 0.72, charred));
          }

          float ndl = max(0.24, dot(vNormal, uSunDir));
          col *= ndl * 1.15;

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
