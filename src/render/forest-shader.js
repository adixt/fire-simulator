import * as THREE from 'three';
import { HALF_WORLD, WORLD_SIZE } from '../config.js';
import { GLSL_UTILS } from './shaders.js';

export function createTreeMaterial(sharedUniforms, isCrown) {
  return new THREE.ShaderMaterial({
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
        if (uIsCrown < 0.5 && charred >= 0.20 && charred < 0.44 && fuelC < 0.04 && cr.a < 0.04 && st.r < 0.08) discard;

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
}
