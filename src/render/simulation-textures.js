import * as THREE from 'three';
import { FLUID_N, GRID_N, TILES_N } from '../config.js';

function createTexture(buffer, size, format, filter) {
  const texture = new THREE.DataTexture(new Uint8Array(buffer), size, size, format);
  texture.magFilter = filter;
  texture.minFilter = filter;
  return texture;
}

export function createSimulationTextures(initial) {
  const { RGBAFormat, RedFormat, LinearFilter, NearestFilter } = THREE;
  const state = createTexture(initial.stateBuf, GRID_N, RGBAFormat, LinearFilter);
  const crown = createTexture(initial.crownBuf, GRID_N, RGBAFormat, LinearFilter);
  const wind = createTexture(initial.windBuf, FLUID_N, RGBAFormat, LinearFilter);
  const tiles = createTexture(initial.tileBuf, TILES_N, RedFormat, NearestFilter);
  const uniforms = {
    uTime: { value: 0 },
    uStateTex: { value: state },
    uCrownTex: { value: crown },
    uWindTex: { value: wind },
    uTileMaskTex: { value: tiles },
    uViewMode: { value: 0 },
    uSunDir: { value: new THREE.Vector3() },
    uSunLight: { value: new THREE.Color() },
    uAmbientLight: { value: new THREE.Color() }
  };

  function upload({ stateBuf, crownBuf, windBuf, tileBuf }) {
    state.image.data = new Uint8Array(stateBuf);
    crown.image.data = new Uint8Array(crownBuf);
    wind.image.data = new Uint8Array(windBuf);
    tiles.image.data = new Uint8Array(tileBuf);
    state.needsUpdate = crown.needsUpdate = wind.needsUpdate = tiles.needsUpdate = true;
  }

  function clear() {
    state.image.data.fill(0);
    crown.image.data.fill(0);
    tiles.image.data.fill(0);
    const windData = wind.image.data;
    for (let i = 0; i < windData.length; i += 4) {
      windData[i] = windData[i + 1] = windData[i + 3] = 127;
      windData[i + 2] = 0;
    }
    state.needsUpdate = crown.needsUpdate = wind.needsUpdate = tiles.needsUpdate = true;
  }

  return {
    uniforms,
    upload,
    clear,
    get stateData() { return state.image.data; },
    get crownData() { return crown.image.data; },
    get windData() { return wind.image.data; },
    get tileMaskData() { return tiles.image.data; }
  };
}
