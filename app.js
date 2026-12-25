import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ============================================================================
 * 1. KONFIGURACJA SYMULACJI I DEFINICJE MISJI
 * ========================================================================== */
const WORLD_SIZE = 320;
const HALF_WORLD = WORLD_SIZE * 0.5;
const GRID_N = 224;                 // 224x224 = 50 176 kolumn x 3 warstwy = 150 528 komórek
const TILE_SIZE = 16;               // Active Tile Chunking: kafle 16x16
const TILES_N = GRID_N / TILE_SIZE; // 14x14 = 196 kafli
const FLUID_N = 80;                 // 80x80 solver płynów 2.5D (Stable Fluids)
const CELL_SIZE = WORLD_SIZE / GRID_N;

const TOOL_COSTS = {
  ignite: 0,
  water: 120,
  retardant: 220,
  firebreak: 60,
  truck: 40,
  inspect: 0
};

const MISSIONS = {
  sandbox: {
    id: 'sandbox',
    badge: 'SANDBOX',
    title: 'Laboratorium Fizyczne',
    desc: 'Brak limitów. Testuj 3-warstwową termodynamikę, ogień zaporowy, FLIR i Active Tile Chunking.',
    seed: 1337,
    windSpeed: 18,
    windDir: 90,
    rh: 28,
    budget: Infinity,
    regen: 0,
    duration: 0,
    buildings: [],
    initialFires: [],
    storm: false,
    canyon: false
  },
  village: {
    id: 'village',
    badge: 'MISJA 1',
    title: 'Obrona Osady „Bór”',
    desc: 'Ocal co najmniej 4 z 6 zabudowań za rzeką przez 3 minuty. Uwaga na przerzuty żagwi nad wodą!',
    seed: 4021,
    windSpeed: 28,
    windDir: 85,
    rh: 20,
    budget: 1200,
    regen: 14,
    duration: 180,
    minBuildings: 4,
    buildings: [
      { x: 64, z: -26 }, { x: 76, z: -12 }, { x: 68, z: 4 },
      { x: 84, z: 14 }, { x: 60, z: 24 }, { x: 78, z: 32 }
    ],
    initialFires: [{ x: -88, z: -14, r: 9 }, { x: -82, z: 16, r: 8 }],
    storm: false,
    canyon: false
  },
  canyon: {
    id: 'canyon',
    badge: 'MISJA 2',
    title: 'Tartak w Wąwozie',
    desc: 'Pożar wspina się stromym zboczem (efekt kominowy). Zatrzymaj front przed tartakiem na grzbiecie!',
    seed: 7719,
    windSpeed: 24,
    windDir: 72,
    rh: 16,
    budget: 1100,
    regen: 15,
    duration: 180,
    minBuildings: 2,
    buildings: [
      { x: 74, z: -10 }, { x: 84, z: 0 }, { x: 74, z: 12 }
    ],
    initialFires: [{ x: -75, z: 20, r: 10 }],
    storm: false,
    canyon: true
  },
  storm: {
    id: 'storm',
    badge: 'MISJA 3',
    title: 'Sucha Burza nad Rezerwatem',
    desc: 'Cykliczne pioruny i zmienny wiatr. Zachowaj ponad 65% powierzchni lasu przez 3:30 min.',
    seed: 9104,
    windSpeed: 26,
    windDir: 125,
    rh: 18,
    budget: 1400,
    regen: 18,
    duration: 210,
    minForestPct: 65,
    buildings: [{ x: 10, z: -12 }, { x: 22, z: -4 }],
    initialFires: [{ x: -62, z: -54, r: 7 }],
    storm: true,
    canyon: false
  }
};

/* ============================================================================
 * 2. INLINE WEB WORKER (BLOB) — FIZYKA 3-WARSTWOWA + STABLE FLUIDS + ACTIVE TILES
 * ========================================================================== */
const WORKER_SOURCE = `
'use strict';

let N = 224;
let NN = N * N;
let TILE = 16;
let TN = N / TILE;
let TNN = TN * TN;
let FN = 80;
let FNN = FN * FN;
let WORLD = 320;
let CELL = WORLD / N;
let epoch = 0;

// Mapy statyczne
let heightMap, slopeX, slopeZ, riverMask, speciesMap;

// 3-warstwowa termodynamika: 0=ściółka, 1=podszyt/pień, 2=korona
let Tg, Tu, Tc;
let Tg2, Tu2, Tc2;
let Fg, Fu, Fc;
let Mg, Mu, Mc;
let retardant, charMap, trunkHP, o2Map;

// Active Tile Chunking
let tileActive, tileNext;

// Solver płynów 2.5D (Stable Fluids)
let vx, vz, vx0, vz0, wz, vort, div, p;

// Parametry środowiskowe
let windSpeed = 18;    // km/h
let windDirDeg = 90;   // stopnie
let relHumidity = 28;  // %
const T_AMB = 22.0;

// PrNG w workerze
let rngState = 123456789;
function rand() {
  rngState = (rngState * 1664525 + 1013904223) >>> 0;
  return rngState / 4294967296;
}

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

function wakeTile(tx, tz) {
  if (tx >= 0 && tx < TN && tz >= 0 && tz < TN) {
    const idx = tz * TN + tx;
    tileActive[idx] = 1;
    tileNext[idx] = 1;
  }
}

function wakeCellHalo(gx, gz, radiusTiles) {
  const tx0 = Math.floor(gx / TILE);
  const tz0 = Math.floor(gz / TILE);
  for (let dz = -radiusTiles; dz <= radiusTiles; dz++) {
    for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
      wakeTile(tx0 + dx, tz0 + dz);
    }
  }
}

function initSim(msg) {
  epoch = msg.epoch;
  N = msg.gridN; NN = N * N;
  TILE = msg.tileSize; TN = N / TILE; TNN = TN * TN;
  FN = msg.fluidN; FNN = FN * FN;
  WORLD = msg.worldSize; CELL = WORLD / N;
  windSpeed = msg.windSpeed;
  windDirDeg = msg.windDir;
  relHumidity = msg.rh;
  rngState = (msg.seed >>> 0) || 1337;

  heightMap = new Float32Array(msg.heightMap);
  slopeX = new Float32Array(msg.slopeX);
  slopeZ = new Float32Array(msg.slopeZ);
  riverMask = new Uint8Array(msg.riverMask);
  speciesMap = new Uint8Array(msg.speciesMap);

  Tg = new Float32Array(NN); Tu = new Float32Array(NN); Tc = new Float32Array(NN);
  Tg2 = new Float32Array(NN); Tu2 = new Float32Array(NN); Tc2 = new Float32Array(NN);
  Fg = new Float32Array(NN); Fu = new Float32Array(NN); Fc = new Float32Array(NN);
  Mg = new Float32Array(NN); Mu = new Float32Array(NN); Mc = new Float32Array(NN);
  retardant = new Float32Array(NN);
  charMap = new Float32Array(NN);
  trunkHP = new Float32Array(NN);
  o2Map = new Float32Array(NN);

  tileActive = new Uint8Array(TNN);
  tileNext = new Uint8Array(TNN);

  vx = new Float32Array(FNN); vz = new Float32Array(FNN);
  vx0 = new Float32Array(FNN); vz0 = new Float32Array(FNN);
  wz = new Float32Array(FNN); vort = new Float32Array(FNN);
  div = new Float32Array(FNN); p = new Float32Array(FNN);

  const baseMoist = clamp(relHumidity / 100, 0.08, 0.85);
  const initFuelG = new Float32Array(msg.fuelG);
  const initFuelU = new Float32Array(msg.fuelU);
  const initFuelC = new Float32Array(msg.fuelC);

  for (let i = 0; i < NN; i++) {
    Tg[i] = T_AMB; Tu[i] = T_AMB; Tc[i] = T_AMB;
    o2Map[i] = 1.0;
    trunkHP[i] = 1.0;
    if (riverMask[i]) {
      Fg[i] = 0; Fu[i] = 0; Fc[i] = 0;
      Mg[i] = 1.0; Mu[i] = 1.0; Mc[i] = 1.0;
    } else {
      Fg[i] = initFuelG[i];
      Fu[i] = initFuelU[i];
      Fc[i] = initFuelC[i];
      // Gatunki: 0=sosna (żywiczna), 1=buk/dąb (wilgotny), 2=martwy świerk (suchy)
      const sp = speciesMap[i];
      const spM = sp === 2 ? 0.25 : (sp === 1 ? 1.38 : 0.88);
      Mg[i] = clamp(baseMoist * spM * 0.85, 0.04, 0.92);
      Mu[i] = clamp(baseMoist * spM * 1.05, 0.05, 0.95);
      Mc[i] = clamp(baseMoist * spM * 1.12, 0.05, 0.98);
    }
  }

  // Wstępne pole wiatru
  const rad = windDirDeg * Math.PI / 180;
  const wms = windSpeed / 3.6;
  const ax = Math.sin(rad) * wms;
  const az = -Math.cos(rad) * wms;
  for (let i = 0; i < FNN; i++) {
    vx[i] = ax; vz[i] = az; wz[i] = 0;
  }

  // Początkowe ogniska
  if (msg.initialFires) {
    for (let k = 0; k < msg.initialFires.length; k++) {
      const f = msg.initialFires[k];
      applyAction({ action: 'ignite', gx: f.gx, gz: f.gz, radius: f.r, strength: 1.0 });
    }
  }
}

function applyAction(cmd) {
  const gx0 = cmd.gx | 0;
  const gz0 = cmd.gz | 0;
  const rad = Math.max(1, Math.ceil(cmd.radius || 5));
  const r2 = rad * rad;

  for (let dz = -rad; dz <= rad; dz++) {
    const gz = gz0 + dz;
    if (gz < 1 || gz >= N - 1) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const gx = gx0 + dx;
      if (gx < 1 || gx >= N - 1) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const falloff = 1.0 - Math.sqrt(d2) / (rad + 0.5);
      const i = gz * N + gx;
      if (riverMask[i]) continue;

      if (cmd.action === 'ignite' || cmd.action === 'lightning') {
        if (retardant[i] > 0.45 && cmd.action !== 'lightning') continue;
        const boost = cmd.action === 'lightning' ? 920 : 760;
        Tg[i] = Math.max(Tg[i], T_AMB + boost * (0.55 + 0.45 * falloff));
        Mg[i] = Math.max(0, Mg[i] - 0.65 * falloff);
        if (cmd.action === 'lightning') {
          Tu[i] = Math.max(Tu[i], 680 * falloff);
          Tc[i] = Math.max(Tc[i], 560 * falloff);
          Mu[i] *= 0.25; Mc[i] *= 0.3;
        }
      } else if (cmd.action === 'water') {
        const cool = (cmd.strength || 1.0) * falloff;
        Tg[i] = T_AMB + (Tg[i] - T_AMB) * Math.max(0.05, 1.0 - 0.88 * cool);
        Tu[i] = T_AMB + (Tu[i] - T_AMB) * Math.max(0.05, 1.0 - 0.85 * cool);
        Tc[i] = T_AMB + (Tc[i] - T_AMB) * Math.max(0.05, 1.0 - 0.88 * cool);
        Mg[i] = Math.min(1.0, Mg[i] + 0.85 * cool);
        Mu[i] = Math.min(1.0, Mu[i] + 0.72 * cool);
        Mc[i] = Math.min(1.0, Mc[i] + 0.72 * cool);
      } else if (cmd.action === 'retardant') {
        const str = falloff * (cmd.strength || 1.0);
        retardant[i] = Math.min(1.0, retardant[i] + 0.95 * str);
        Mg[i] = Math.min(1.0, Mg[i] + 0.55 * str);
        Mu[i] = Math.min(1.0, Mu[i] + 0.55 * str);
        Mc[i] = Math.min(1.0, Mc[i] + 0.55 * str);
        Tg[i] = T_AMB + (Tg[i] - T_AMB) * (1.0 - 0.55 * str);
        Tu[i] = T_AMB + (Tu[i] - T_AMB) * (1.0 - 0.55 * str);
        Tc[i] = T_AMB + (Tc[i] - T_AMB) * (1.0 - 0.55 * str);
      } else if (cmd.action === 'firebreak') {
        Fg[i] *= 0.04;
        Fu[i] *= 0.05;
        Fc[i] *= 0.12;
        Tg[i] = Math.min(Tg[i], 90);
        charMap[i] = Math.max(charMap[i], 0.35);
      }
    }
  }
  const tileR = Math.max(1, Math.ceil(rad / TILE) + 1);
  wakeCellHalo(gx0, gz0, tileR);
}

/* --- SOLVER PŁYNÓW 2.5D (STABLE FLUIDS + PIROKONWEKCJA + WIROWOŚĆ) --- */
function stepFluid(dt) {
  const rad = windDirDeg * Math.PI / 180;
  const wms = windSpeed / 3.6;
  const ambX = Math.sin(rad) * wms;
  const ambZ = -Math.cos(rad) * wms;
  const ratio = N / FN;

  for (let fz = 1; fz < FN - 1; fz++) {
    const gz = Math.min(N - 2, (fz * ratio) | 0);
    for (let fx = 1; fx < FN - 1; fx++) {
      const gx = Math.min(N - 2, (fx * ratio) | 0);
      const fi = fz * FN + fx;
      const gi = gz * N + gx;

      const maxT = Math.max(Tg[gi], Tu[gi], Tc[gi]);
      const dT = Math.max(0, maxT - T_AMB);

      const targetWz = Math.min(26.0, dT * 0.026);
      wz[fi] += (targetWz - wz[fi]) * Math.min(1.0, dt * 3.2);

      const sx = slopeX[gi], sz = slopeZ[gi];
      const deflectX = ambX - sx * (ambX * sx + ambZ * sz) * 0.45;
      const deflectZ = ambZ - sz * (ambX * sx + ambZ * sz) * 0.45;

      vx[fi] += (deflectX - vx[fi]) * Math.min(1.0, dt * 0.85);
      vz[fi] += (deflectZ - vz[fi]) * Math.min(1.0, dt * 0.85);
    }
  }

  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      const dwx = (wz[fi + 1] - wz[fi - 1]) * 0.5;
      const dwz = (wz[fi + FN] - wz[fi - FN]) * 0.5;
      vx[fi] += dwx * dt * 1.15;
      vz[fi] += dwz * dt * 1.15;
      vort[fi] = (vz[fi + 1] - vz[fi - 1]) - (vx[fi + FN] - vx[fi - FN]);
    }
  }

  for (let fz = 2; fz < FN - 2; fz++) {
    for (let fx = 2; fx < FN - 2; fx++) {
      const fi = fz * FN + fx;
      const nx = Math.abs(vort[fi + 1]) - Math.abs(vort[fi - 1]);
      const nz = Math.abs(vort[fi + FN]) - Math.abs(vort[fi - FN]);
      const len = Math.hypot(nx, nz) + 1e-4;
      const eps = 0.28 * dt;
      vx[fi] += (nz / len) * vort[fi] * eps;
      vz[fi] -= (nx / len) * vort[fi] * eps;
    }
  }

  vx0.set(vx); vz0.set(vz);
  const scale = dt / (WORLD / FN);
  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      const x = clamp(fx - vx0[fi] * scale, 0.5, FN - 1.5);
      const z = clamp(fz - vz0[fi] * scale, 0.5, FN - 1.5);
      const x0 = x | 0, z0 = z | 0;
      const tx = x - x0, tz = z - z0;
      const i00 = z0 * FN + x0;
      const i10 = i00 + 1;
      const i01 = i00 + FN;
      const i11 = i01 + 1;

      vx[fi] = (1 - tx) * ((1 - tz) * vx0[i00] + tz * vx0[i01]) + tx * ((1 - tz) * vx0[i10] + tz * vx0[i11]);
      vz[fi] = (1 - tx) * ((1 - tz) * vz0[i00] + tz * vz0[i01]) + tx * ((1 - tz) * vz0[i10] + tz * vz0[i11]);
    }
  }

  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      div[fi] = -0.5 * ((vx[fi + 1] - vx[fi - 1]) + (vz[fi + FN] - vz[fi - FN]));
      p[fi] = 0;
    }
  }
  for (let iter = 0; iter < 4; iter++) {
    for (let fz = 1; fz < FN - 1; fz++) {
      for (let fx = 1; fx < FN - 1; fx++) {
        const fi = fz * FN + fx;
        p[fi] = (div[fi] + p[fi - 1] + p[fi + 1] + p[fi - FN] + p[fi + FN]) * 0.25;
      }
    }
  }
  for (let fz = 1; fz < FN - 1; fz++) {
    for (let fx = 1; fx < FN - 1; fx++) {
      const fi = fz * FN + fx;
      vx[fi] = clamp(vx[fi] - 0.5 * (p[fi + 1] - p[fi - 1]), -32, 32);
      vz[fi] = clamp(vz[fi] - 0.5 * (p[fi + FN] - p[fi - FN]), -32, 32);
    }
  }
}

/* --- KROK TERMODYNAMIKI Z ACTIVE TILE CHUNKING --- */
function stepPhysics(dt, stateRGBA, crownRGBA, windRGBA, tileMaskOut) {
  const tStart = performance.now();
  stepFluid(dt);

  tileNext.fill(0);
  const fScale = FN / N;
  const ambMoist = clamp(relHumidity / 100, 0.08, 0.85);

  let activeTiles = 0;
  let totalPowerMW = 0;
  let burnedCells = 0;
  let totalLandCells = 0;

  const spottingEvents = [];
  const fallingEvents = [];

  for (let tz = 0; tz < TN; tz++) {
    for (let tx = 0; tx < TN; tx++) {
      const tIdx = tz * TN + tx;
      if (!tileActive[tIdx]) continue;
      activeTiles++;

      const gxStart = tx * TILE;
      const gzStart = tz * TILE;
      const gxEnd = Math.min(N - 1, gxStart + TILE);
      const gzEnd = Math.min(N - 1, gzStart + TILE);

      let tileStillHot = false;
      let wakeL = false, wakeR = false, wakeU = false, wakeD = false;

      for (let gz = Math.max(1, gzStart); gz < gzEnd; gz++) {
        const fz = Math.min(FN - 1, (gz * fScale) | 0);
        for (let gx = Math.max(1, gxStart); gx < gxEnd; gx++) {
          const i = gz * N + gx;
          if (riverMask[i]) {
            Tg2[i] = T_AMB; Tu2[i] = T_AMB; Tc2[i] = T_AMB;
            continue;
          }

          const fx = Math.min(FN - 1, (gx * fScale) | 0);
          const fi = fz * FN + fx;
          const wvx = vx[fi];
          const wvz = vz[fi];
          const wwz = wz[fi];
          const windMag = Math.hypot(wvx, wvz);

          let tg = Tg[i], tu = Tu[i], tc = Tc[i];
          const sx = slopeX[i], sz = slopeZ[i];

          let heatInG = 0, heatInU = 0, heatInC = 0;
          const nOffsets = [-1, 1, -N, N];
          const ndx = [-1, 1, 0, 0];
          const ndz = [0, 0, -1, 1];

          for (let k = 0; k < 4; k++) {
            const ni = i + nOffsets[k];
            const dirX = -ndx[k], dirZ = -ndz[k];
            const windAlign = Math.max(0, wvx * dirX + wvz * dirZ);
            const slopeAlign = Math.max(0, sx * dirX + sz * dirZ);
            const boost = 1.0 + windAlign * 0.24 + slopeAlign * 3.1;

            const nTg = Tg[ni];
            if (nTg > tg) {
              const radTerm = nTg > 260 ? Math.pow((nTg - 220) * 0.0014, 3.2) * 185 : 0;
              heatInG += ((nTg - tg) * 0.28 + radTerm) * boost;
            }
            const nTu = Tu[ni];
            if (nTu > tu) {
              const radU = nTu > 280 ? Math.pow((nTu - 240) * 0.0014, 3.2) * 160 : 0;
              heatInU += ((nTu - tu) * 0.22 + radU) * (1.0 + windAlign * 0.22 + slopeAlign * 2.4);
            }
            const nTc = Tc[ni];
            if (nTc > tc) {
              const radC = nTc > 300 ? Math.pow((nTc - 260) * 0.0014, 3.2) * 230 : 0;
              heatInC += ((nTc - tc) * 0.26 + radC) * (1.0 + windAlign * 0.34 + slopeAlign * 2.1);
            }
          }

          const convUp = 1.0 + wwz * 0.14;
          if (tg > tu) heatInU += (tg - tu) * 0.42 * convUp;
          if (tu > tc) heatInC += (tu - tc) * 0.36 * convUp;
          if (tc > tu) heatInU += (tc - tu) * 0.12;

          const retBlock = 1.0 - retardant[i] * 0.88;
          const sp = speciesMap[i];
          const resinBoost = sp === 0 ? 1.25 : (sp === 2 ? 1.42 : 0.84);

          let o2 = o2Map[i];
          o2 = clamp(o2 + (1.0 - o2) * (0.45 + windMag * 0.12) * dt, 0.18, 1.0);

          // --- WARSTWA 0: ŚCIÓŁKA ---
          let qCombG = 0;
          tg += heatInG * dt * 0.82;
          if (tg > 85 && Mg[i] > 0) {
            const evap = Math.min(Mg[i], (tg - 85) * 0.0042 * dt);
            Mg[i] -= evap;
            tg -= evap * 240;
          }
          if (tg > 250 && Fg[i] > 0.005 && Mg[i] < 0.18) {
            const rate = clamp((tg - 240) / 520, 0.08, 1.5) * Fg[i] * o2 * retBlock * resinBoost;
            const burn = Math.min(Fg[i], rate * 0.24 * dt);
            Fg[i] -= burn;
            qCombG = burn * 3200;
            tg += qCombG;
            o2 -= burn * 0.85;
            charMap[i] = Math.min(1.0, charMap[i] + burn * 1.9);
          }
          tg -= (tg - T_AMB) * (0.22 + windMag * 0.008) * dt;
          tg = clamp(tg, T_AMB, 1080);

          // --- WARSTWA 1: PODSZYT / PNIE ---
          let qCombU = 0;
          tu += heatInU * dt * 0.68;
          if (tu > 92 && Mu[i] > 0) {
            const evap = Math.min(Mu[i], (tu - 92) * 0.0034 * dt);
            Mu[i] -= evap;
            tu -= evap * 260;
          }
          if (tu > 290 && Fu[i] > 0.005 && Mu[i] < 0.16) {
            const flaming = tu > 360 ? 1.0 : 0.35;
            const rate = clamp((tu - 270) / 560, 0.06, 1.4) * Fu[i] * o2 * retBlock * resinBoost * flaming;
            const burn = Math.min(Fu[i], rate * 0.14 * dt);
            Fu[i] -= burn;
            qCombU = burn * 3650;
            tu += qCombU;
            o2 -= burn * 0.7;
            charMap[i] = Math.min(1.0, charMap[i] + burn * 1.4);

            if (trunkHP[i] > 0) {
              trunkHP[i] -= burn * 1.35;
              if (trunkHP[i] <= 0 && fallingEvents.length < 18) {
                trunkHP[i] = -1;
                fallingEvents.push({ gx, gz, vx: wvx + sx * 4, vz: wvz + sz * 4 });
              }
            }
          }
          tu -= (tu - T_AMB) * 0.16 * dt;
          tu = clamp(tu, T_AMB, 1120);

          // --- WARSTWA 2: KORONY ---
          let qCombC = 0;
          tc += heatInC * dt * 0.72;
          if (tc > 96 && Mc[i] > 0) {
            const evap = Math.min(Mc[i], (tc - 96) * 0.0038 * dt);
            Mc[i] -= evap;
            tc -= evap * 250;
          }
          if (tc > 325 && Fc[i] > 0.005 && Mc[i] < 0.15) {
            const rate = clamp((tc - 305) / 560, 0.1, 1.65) * Fc[i] * o2 * retBlock * resinBoost;
            const burn = Math.min(Fc[i], rate * 0.21 * dt);
            Fc[i] -= burn;
            qCombC = burn * 4100;
            tc += qCombC;
            o2 -= burn * 0.6;
            charMap[i] = Math.min(1.0, charMap[i] + burn * 1.2);

            if (tc > 520 && wwz > 5.0 && spottingEvents.length < 14 && rand() < 0.0038 * dt * (1 + windMag * 0.15)) {
              spottingEvents.push({
                gx, gz,
                vx: wvx * (0.95 + rand() * 0.55) + (rand() - 0.5) * 3.0,
                vy: 7.0 + wwz * (0.55 + rand() * 0.45),
                vz: wvz * (0.95 + rand() * 0.55) + (rand() - 0.5) * 3.0,
                temp: tc
              });
            }
          }
          tc -= (tc - T_AMB) * (0.19 + windMag * 0.01) * dt;
          tc = clamp(tc, T_AMB, 1160);

          if (tg < 40 && Mg[i] < ambMoist * 0.7) {
            Mg[i] += (ambMoist * 0.7 - Mg[i]) * 0.015 * dt;
          }
          if (retardant[i] > 0 && tg > 380) {
            retardant[i] = Math.max(0, retardant[i] - 0.012 * dt);
          }

          o2Map[i] = clamp(o2, 0.15, 1.0);
          Tg2[i] = tg; Tu2[i] = tu; Tc2[i] = tc;

          const peakT = Math.max(tg, tu, tc);
          totalPowerMW += (qCombG + qCombU + qCombC) * 0.00055;

          if (peakT > T_AMB + 4.0) {
            tileStillHot = true;
            if (gx - gxStart <= 2) wakeL = true;
            if (gxEnd - 1 - gx <= 2) wakeR = true;
            if (gz - gzStart <= 2) wakeU = true;
            if (gzEnd - 1 - gz <= 2) wakeD = true;
          }
        }
      }

      if (tileStillHot) {
        tileNext[tIdx] = 1;
        if (wakeL) wakeTile(tx - 1, tz);
        if (wakeR) wakeTile(tx + 1, tz);
        if (wakeU) wakeTile(tx, tz - 1);
        if (wakeD) wakeTile(tx, tz + 1);
      }
    }
  }

  for (let tz = 0; tz < TN; tz++) {
    for (let tx = 0; tx < TN; tx++) {
      const tIdx = tz * TN + tx;
      if (!tileActive[tIdx]) continue;
      const gxStart = tx * TILE;
      const gzStart = tz * TILE;
      for (let gz = gzStart; gz < gzStart + TILE; gz++) {
        let idx = gz * N + gxStart;
        for (let dx = 0; dx < TILE; dx++, idx++) {
          Tg[idx] = Tg2[idx];
          Tu[idx] = Tu2[idx];
          Tc[idx] = Tc2[idx];
        }
      }
    }
  }

  const tmpT = tileActive; tileActive = tileNext; tileNext = tmpT;

  for (let i = 0; i < NN; i++) {
    const o = i * 4;
    if (!riverMask[i]) {
      totalLandCells++;
      if (charMap[i] > 0.42) burnedCells++;
    }
    const maxT = Math.max(Tg[i], Tu[i]);
    stateRGBA[o]     = clamp(((maxT - T_AMB) / 1000) * 255, 0, 255) | 0;
    stateRGBA[o + 1] = clamp(charMap[i] * 255, 0, 255) | 0;
    stateRGBA[o + 2] = clamp(Mg[i] * 255, 0, 255) | 0;
    stateRGBA[o + 3] = clamp(retardant[i] * 255, 0, 255) | 0;

    crownRGBA[o]     = clamp(((Tc[i] - T_AMB) / 1050) * 255, 0, 255) | 0;
    crownRGBA[o + 1] = clamp(Fc[i] * 255, 0, 255) | 0;
    crownRGBA[o + 2] = clamp(((Tg[i] - T_AMB) / 1000) * 255, 0, 255) | 0;
    crownRGBA[o + 3] = clamp(Fg[i] * 255, 0, 255) | 0;
  }

  for (let i = 0; i < FNN; i++) {
    const o = i * 4;
    windRGBA[o]     = clamp((vx[i] / 32) * 127.5 + 127.5, 0, 255) | 0;
    windRGBA[o + 1] = clamp((vz[i] / 32) * 127.5 + 127.5, 0, 255) | 0;
    windRGBA[o + 2] = clamp((wz[i] / 26) * 255, 0, 255) | 0;
    windRGBA[o + 3] = clamp((vort[i] / 12) * 127.5 + 127.5, 0, 255) | 0;
  }

  for (let i = 0; i < TNN; i++) {
    tileMaskOut[i] = tileActive[i] ? 255 : 0;
  }

  const physicsMs = performance.now() - tStart;
  return {
    physicsMs,
    activeTiles,
    totalPowerMW,
    burnedPct: totalLandCells > 0 ? (burnedCells / totalLandCells) * 100 : 0,
    burnedHa: burnedCells * (CELL * CELL) / 10000,
    spottingEvents,
    fallingEvents
  };
}

function inspectCell(gx, gz) {
  gx = clamp(gx | 0, 0, N - 1);
  gz = clamp(gz | 0, 0, N - 1);
  const i = gz * N + gx;
  const fx = clamp((gx * FN / N) | 0, 0, FN - 1);
  const fz = clamp((gz * FN / N) | 0, 0, FN - 1);
  const fi = fz * FN + fx;
  const tx = (gx / TILE) | 0;
  const tz = (gz / TILE) | 0;
  return {
    tg: Tg[i], tu: Tu[i], tc: Tc[i],
    mg: Mg[i], fg: Fg[i], fc: Fc[i],
    vx: vx[fi], vz: vz[fi], wz: wz[fi],
    tx, tz, active: tileActive[tz * TN + tx] === 1
  };
}

self.onmessage = function(e) {
  const msg = e.data;
  if (msg.type === 'init') {
    initSim(msg);
    self.postMessage({ type: 'ready', epoch });
  } else if (msg.type === 'env') {
    if (msg.windSpeed !== undefined) windSpeed = msg.windSpeed;
    if (msg.windDir !== undefined) windDirDeg = msg.windDir;
    if (msg.rh !== undefined) relHumidity = msg.rh;
  } else if (msg.type === 'action') {
    applyAction(msg);
  } else if (msg.type === 'inspect') {
    self.postMessage({ type: 'inspectResult', data: inspectCell(msg.gx, msg.gz) });
  } else if (msg.type === 'step') {
    if (msg.epoch !== epoch) return;
    if (msg.actions && msg.actions.length) {
      for (let i = 0; i < msg.actions.length; i++) applyAction(msg.actions[i]);
    }
    const stateRGBA = new Uint8Array(msg.stateBuf);
    const crownRGBA = new Uint8Array(msg.crownBuf);
    const windRGBA = new Uint8Array(msg.windBuf);
    const tileMaskOut = new Uint8Array(msg.tileBuf);

    const stats = stepPhysics(msg.dt, stateRGBA, crownRGBA, windRGBA, tileMaskOut);

    let buildingTemps = null;
    if (msg.buildingCells && msg.buildingCells.length) {
      buildingTemps = new Float32Array(msg.buildingCells.length);
      for (let k = 0; k < msg.buildingCells.length; k++) {
        const idx = msg.buildingCells[k];
        buildingTemps[k] = Math.max(Tg[idx], Tu[idx], Tc[idx]);
      }
    }

    self.postMessage({
      type: 'snapshot',
      epoch,
      stats,
      buildingTemps,
      stateBuf: stateRGBA.buffer,
      crownBuf: crownRGBA.buffer,
      windBuf: windRGBA.buffer,
      tileBuf: tileMaskOut.buffer
    }, [stateRGBA.buffer, crownRGBA.buffer, windRGBA.buffer, tileMaskOut.buffer]);
  }
};
`;

/* ============================================================================
 * 3. GENERATOR TERENU, RZEKI I BIOMÓW
 * ========================================================================== */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise2D(seed) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = (rand() * (i + 1)) | 0;
    const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + t * (b - a); }
  function grad(h, x, y) {
    switch (h & 7) {
      case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y;
      case 4: return x; case 5: return -x; case 6: return y; default: return -y;
    }
  }

  return function (x, y) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
    const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
    const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v);
  };
}

function generateWorldData(mission) {
  const noise = makeNoise2D(mission.seed);
  const noise2 = makeNoise2D(mission.seed + 509);
  const rand = mulberry32(mission.seed + 99);

  const heightMap = new Float32Array(GRID_N * GRID_N);
  const slopeX = new Float32Array(GRID_N * GRID_N);
  const slopeZ = new Float32Array(GRID_N * GRID_N);
  const riverMask = new Uint8Array(GRID_N * GRID_N);
  const speciesMap = new Uint8Array(GRID_N * GRID_N);
  const fuelG = new Float32Array(GRID_N * GRID_N);
  const fuelU = new Float32Array(GRID_N * GRID_N);
  const fuelC = new Float32Array(GRID_N * GRID_N);

  for (let gz = 0; gz < GRID_N; gz++) {
    const wz = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
    const riverCenterX = mission.canyon
      ? -115 + Math.sin(wz * 0.02) * 14
      : 22 + Math.sin(wz * 0.022) * 26 + Math.cos(wz * 0.011) * 12;

    for (let gx = 0; gx < GRID_N; gx++) {
      const wx = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
      const i = gz * GRID_N + gx;

      let h = 0, amp = 18, freq = 0.0075;
      for (let o = 0; o < 4; o++) {
        const n = noise(wx * freq + 12, wz * freq - 8);
        h += (1.0 - Math.abs(n)) * amp;
        amp *= 0.48;
        freq *= 2.08;
      }

      if (mission.canyon) {
        const ramp = ((wx + HALF_WORLD) / WORLD_SIZE) * 34;
        const gorge = Math.abs(wz) * 0.12;
        h = h * 0.55 + ramp + gorge;
      } else {
        h += 4;
      }

      const distRiver = Math.abs(wx - riverCenterX);
      const riverHalfW = mission.canyon ? 6.5 : 8.5;
      if (distRiver < riverHalfW + 14) {
        const t = Math.max(0, Math.min(1, (distRiver - riverHalfW) / 14));
        const smooth = t * t * (3 - 2 * t);
        h = h * smooth + 1.2 * (1 - smooth);
      }
      if (distRiver < riverHalfW) {
        riverMask[i] = 1;
        h = 0.8;
      }

      heightMap[i] = h;

      const bio = noise2(wx * 0.018, wz * 0.018);
      if (bio > 0.28 && h > 16) {
        speciesMap[i] = 2;
        fuelG[i] = 0.95; fuelU[i] = 0.9; fuelC[i] = 0.92;
      } else if (bio < -0.14 || distRiver < riverHalfW + 18) {
        speciesMap[i] = 1;
        fuelG[i] = 0.72; fuelU[i] = 0.78; fuelC[i] = 0.85;
      } else {
        speciesMap[i] = 0;
        fuelG[i] = 0.88; fuelU[i] = 0.86; fuelC[i] = 0.95;
      }

      const jitter = 0.82 + rand() * 0.34;
      fuelG[i] = Math.min(1, fuelG[i] * jitter);
      fuelU[i] = Math.min(1, fuelU[i] * jitter);
      fuelC[i] = Math.min(1, fuelC[i] * jitter);
    }
  }

  for (let gz = 1; gz < GRID_N - 1; gz++) {
    for (let gx = 1; gx < GRID_N - 1; gx++) {
      const i = gz * GRID_N + gx;
      slopeX[i] = (heightMap[i + 1] - heightMap[i - 1]) / (2 * CELL_SIZE);
      slopeZ[i] = (heightMap[i + GRID_N] - heightMap[i - GRID_N]) / (2 * CELL_SIZE);
    }
  }

  return { heightMap, slopeX, slopeZ, riverMask, speciesMap, fuelG, fuelU, fuelC };
}

/* ============================================================================
 * 4. PROCEDURALNE AUDIO (WEB AUDIO API)
 * ========================================================================== */
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.fireGain = null;
    this.windGain = null;
    this.crackleTimer = 0;
  }

  toggle() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.04 * white) / 1.04;
        data[i] = last * 3.2;
      }

      const fireSrc = this.ctx.createBufferSource();
      fireSrc.buffer = noiseBuf;
      fireSrc.loop = true;
      const fireFilter = this.ctx.createBiquadFilter();
      fireFilter.type = 'lowpass';
      fireFilter.frequency.value = 260;
      this.fireGain = this.ctx.createGain();
      this.fireGain.gain.value = 0;
      fireSrc.connect(fireFilter).connect(this.fireGain).connect(this.ctx.destination);
      fireSrc.start();

      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 540;
      windFilter.Q.value = 2.4;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(windFilter).connect(this.windGain).connect(this.ctx.destination);
      windSrc.start();
    }

    this.enabled = !this.enabled;
    if (this.enabled && this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.enabled) {
      this.fireGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    }
    return this.enabled;
  }

  update(powerMW, windSpeed, dt) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const fLvl = Math.min(0.45, Math.sqrt(powerMW / 60) * 0.25);
    const wLvl = Math.min(0.18, (windSpeed / 60) * 0.16);
    this.fireGain.gain.setTargetAtTime(fLvl, now, 0.15);
    this.windGain.gain.setTargetAtTime(wLvl, now, 0.2);

    this.crackleTimer -= dt;
    if (powerMW > 2 && this.crackleTimer <= 0) {
      this.crackleTimer = Math.max(0.05, 0.35 - powerMW * 0.003) * (0.5 + Math.random());
      this.playCrackle(Math.min(0.16, 0.04 + powerMW * 0.001));
    }
  }

  playCrackle(vol) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(900 + Math.random() * 1800, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(140, this.ctx.currentTime + 0.035);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.04);
    osc.connect(g).connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.045);
  }

  playTone(freqStart, freqEnd, dur, type = 'sawtooth', vol = 0.12) {
    if (!this.enabled || !this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, this.ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + dur + 0.02);
  }
}

/* ============================================================================
 * 5. GŁÓWNA APLIKACJA 3D (THREE.JS + SHADERY + GAMEPLAY + WORKER BRIDGE)
 * ========================================================================== */
const canvas = document.getElementById('sim-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8db6d8);
scene.fog = new THREE.FogExp2(0x96b9d4, 0.0018);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.8, 1200);
camera.position.set(-140, 128, 168);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 24;
controls.maxDistance = 420;
controls.mouseButtons = {
  LEFT: null,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.ROTATE
};

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.58, 0.45, 0.82
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

const hemiLight = new THREE.HemisphereLight(0xbbe0ff, 0x3b4d32, 0.85);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
sunLight.position.set(140, 190, 95);
scene.add(sunLight);

let stateData = new Uint8Array(GRID_N * GRID_N * 4);
let crownData = new Uint8Array(GRID_N * GRID_N * 4);
let windData = new Uint8Array(FLUID_N * FLUID_N * 4);
let tileMaskData = new Uint8Array(TILES_N * TILES_N);

const stateTex = new THREE.DataTexture(stateData, GRID_N, GRID_N, THREE.RGBAFormat);
stateTex.magFilter = THREE.LinearFilter; stateTex.minFilter = THREE.LinearFilter;
const crownTex = new THREE.DataTexture(crownData, GRID_N, GRID_N, THREE.RGBAFormat);
crownTex.magFilter = THREE.LinearFilter; crownTex.minFilter = THREE.LinearFilter;
const windTex = new THREE.DataTexture(windData, FLUID_N, FLUID_N, THREE.RGBAFormat);
windTex.magFilter = THREE.LinearFilter; windTex.minFilter = THREE.LinearFilter;
const tileMaskTex = new THREE.DataTexture(tileMaskData, TILES_N, TILES_N, THREE.RedFormat);
tileMaskTex.magFilter = THREE.NearestFilter; tileMaskTex.minFilter = THREE.NearestFilter;

const sharedUniforms = {
  uTime: { value: 0 },
  uStateTex: { value: stateTex },
  uCrownTex: { value: crownTex },
  uWindTex: { value: windTex },
  uTileMaskTex: { value: tileMaskTex },
  uViewMode: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() }
};

const GLSL_UTILS = `
vec3 blackbody(float tNorm) {
  float t = clamp(tNorm, 0.0, 1.0);
  if (t < 0.14) return vec3(0.0);
  float x = (t - 0.14) / 0.86;
  vec3 c1 = vec3(0.65, 0.04, 0.0);
  vec3 c2 = vec3(1.0, 0.38, 0.02);
  vec3 c3 = vec3(1.0, 0.88, 0.42);
  vec3 c4 = vec3(1.45, 1.45, 1.25);
  if (x < 0.35) return mix(vec3(0.0), c1, x / 0.35);
  if (x < 0.68) return mix(c1, c2, (x - 0.35) / 0.33);
  if (x < 0.88) return mix(c2, c3, (x - 0.68) / 0.20);
  return mix(c3, c4, (x - 0.88) / 0.12);
}

vec3 flirIronbow(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.03, 0.02, 0.14);
  vec3 c1 = vec3(0.32, 0.04, 0.48);
  vec3 c2 = vec3(0.82, 0.16, 0.25);
  vec3 c3 = vec3(0.98, 0.66, 0.08);
  vec3 c4 = vec3(1.15, 1.15, 1.08);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) * 4.0);
  if (t < 0.78) return mix(c2, c3, (t - 0.50) / 0.28);
  return mix(c3, c4, (t - 0.78) / 0.22);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

let currentMission = MISSIONS.sandbox;
let worldData = null;
let simEpoch = 0;
let workerBusy = false;
let workerReady = false;
let queuedActions = [];

let paused = false;
let timeScale = 1;
let simClock = 0;
let activeTool = 'ignite';
let viewMode = 'normal';
let budget = Infinity;
let missionFinished = false;
let peakPowerMW = 0;
let workerMsAvg = 0;
let lastStats = { physicsMs: 0, activeTiles: 0, totalPowerMW: 0, burnedPct: 0, burnedHa: 0 };
let stormTimer = 18;
let weatherTimer = 28;
let qualityMode = 'auto';
let effectiveQuality = 'high';
let fpsFrames = 0, fpsAccum = 0, currentFPS = 60;

let terrainMesh = null;
let trunkInstanced = null;
let crownInstanced = null;
let treeMeta = [];
let fallingTrees = [];
let buildingMeshes = [];
let buildingCells = [];
let buildingStates = [];
let aircraftList = [];

let flameMesh = null;
const MAX_FLAMES = 1600;
let smokePoints = null, smokeData = null;
const MAX_SMOKE = 4500;
let emberPoints = null, emberData = null;
const MAX_EMBERS = 1200;
let windArrows = null;

let isDraggingTool = false;
let lastDragWorld = null;
const cursorRing = new THREE.Mesh(
  new THREE.RingGeometry(4.2, 5.1, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xff6b2b, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false })
);
cursorRing.visible = false;
scene.add(cursorRing);

const audio = new AudioEngine();

const workerBlob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
const workerURL = URL.createObjectURL(workerBlob);
const physicsWorker = new Worker(workerURL);

let freeStateBuf = new Uint8Array(GRID_N * GRID_N * 4).buffer;
let freeCrownBuf = new Uint8Array(GRID_N * GRID_N * 4).buffer;
let freeWindBuf = new Uint8Array(FLUID_N * FLUID_N * 4).buffer;
let freeTileBuf = new Uint8Array(TILES_N * TILES_N).buffer;

physicsWorker.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'ready') {
    if (msg.epoch === simEpoch) {
      workerReady = true;
      workerBusy = false;
    }
  } else if (msg.type === 'inspectResult') {
    updateInspectorUI(msg.data);
  } else if (msg.type === 'snapshot') {
    if (msg.epoch !== simEpoch) {
      freeStateBuf = msg.stateBuf;
      freeCrownBuf = msg.crownBuf;
      freeWindBuf = msg.windBuf;
      freeTileBuf = msg.tileBuf;
      workerBusy = false;
      return;
    }

    const oldState = stateData.buffer;
    const oldCrown = crownData.buffer;
    const oldWind = windData.buffer;
    const oldTile = tileMaskData.buffer;

    stateData = new Uint8Array(msg.stateBuf);
    crownData = new Uint8Array(msg.crownBuf);
    windData = new Uint8Array(msg.windBuf);
    tileMaskData = new Uint8Array(msg.tileBuf);

    stateTex.image.data = stateData; stateTex.needsUpdate = true;
    crownTex.image.data = crownData; crownTex.needsUpdate = true;
    windTex.image.data = windData; windTex.needsUpdate = true;
    tileMaskTex.image.data = tileMaskData; tileMaskTex.needsUpdate = true;

    freeStateBuf = oldState;
    freeCrownBuf = oldCrown;
    freeWindBuf = oldWind;
    freeTileBuf = oldTile;

    lastStats = msg.stats;
    peakPowerMW = Math.max(peakPowerMW, lastStats.totalPowerMW);
    workerMsAvg = workerMsAvg === 0 ? lastStats.physicsMs : workerMsAvg * 0.9 + lastStats.physicsMs * 0.1;

    if (msg.stats.spottingEvents.length) {
      for (const ev of msg.stats.spottingEvents) spawnSpottingEmber(ev);
    }
    if (msg.stats.fallingEvents.length) {
      for (const ev of msg.stats.fallingEvents) triggerTreeFall(ev);
    }

    if (msg.buildingTemps && buildingStates.length) {
      for (let i = 0; i < buildingStates.length; i++) {
        const b = buildingStates[i];
        if (!b.destroyed && msg.buildingTemps[i] > 260) {
          b.hp -= (msg.buildingTemps[i] - 240) * 0.035;
          if (b.hp <= 0) {
            b.destroyed = true;
            buildingMeshes[i].traverse((obj) => {
              if (obj.isMesh) obj.material = new THREE.MeshStandardMaterial({ color: 0x1c1715, roughness: 1 });
            });
            showToast('⚠️ Obiekt spłonął! Wzmocnij obronę!');
            audio.playTone(420, 160, 0.45, 'sawtooth', 0.14);
          }
        }
      }
    }

    updateFlamesFromState();
    drawMinimap();
    workerBusy = false;
  }
};

/* ============================================================================
 * 6. BUDOWA TERENU, LASU, PŁOMIENI, CZĄSTECZEK I BUDYNKÓW
 * ========================================================================== */
function sampleHeightWorld(wx, wz) {
  if (!worldData) return 0;
  const fx = ((wx + HALF_WORLD) / WORLD_SIZE) * (GRID_N - 1);
  const fz = ((wz + HALF_WORLD) / WORLD_SIZE) * (GRID_N - 1);
  const x0 = Math.max(0, Math.min(GRID_N - 2, fx | 0));
  const z0 = Math.max(0, Math.min(GRID_N - 2, fz | 0));
  const tx = fx - x0, tz = fz - z0;
  const h = worldData.heightMap;
  const h00 = h[z0 * GRID_N + x0];
  const h10 = h[z0 * GRID_N + x0 + 1];
  const h01 = h[(z0 + 1) * GRID_N + x0];
  const h11 = h[(z0 + 1) * GRID_N + x0 + 1];
  return (1 - tx) * ((1 - tz) * h00 + tz * h01) + tx * ((1 - tz) * h10 + tz * h11);
}

function worldToGrid(wx, wz) {
  return {
    gx: Math.max(0, Math.min(GRID_N - 1, Math.floor(((wx + HALF_WORLD) / WORLD_SIZE) * GRID_N))),
    gz: Math.max(0, Math.min(GRID_N - 1, Math.floor(((wz + HALF_WORLD) / WORLD_SIZE) * GRID_N)))
  };
}

function buildTerrain() {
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
          float active = texture2D(uTileMaskTex, uv).r;
          vec2 tileFrac = fract(uv * uTilesN);
          float border = step(0.955, max(tileFrac.x, tileFrac.y)) + step(min(tileFrac.x, tileFrac.y), 0.035);
          vec3 tileCol = active > 0.5 ? vec3(0.1, 0.92, 1.0) : vec3(0.12, 0.16, 0.25);
          col = mix(col, tileCol, active > 0.5 ? 0.34 : 0.12);
          col = mix(col, active > 0.5 ? vec3(0.45, 1.0, 1.0) : vec3(0.35, 0.45, 0.6), clamp(border, 0.0, 1.0) * 0.55);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  terrainMesh = new THREE.Mesh(geom, mat);
  scene.add(terrainMesh);
}

function buildForest() {
  if (trunkInstanced) { scene.remove(trunkInstanced); trunkInstanced.geometry.dispose(); trunkInstanced.material.dispose(); }
  if (crownInstanced) { scene.remove(crownInstanced); crownInstanced.geometry.dispose(); crownInstanced.material.dispose(); }

  const maxTrees = effectiveQuality === 'low' ? 3600 : (effectiveQuality === 'medium' ? 5800 : 8600);
  const rand = mulberry32(currentMission.seed + 444);

  treeMeta = [];
  fallingTrees = [];

  for (let attempt = 0; attempt < maxTrees * 1.55 && treeMeta.length < maxTrees; attempt++) {
    const wx = (rand() - 0.5) * (WORLD_SIZE - 8);
    const wz = (rand() - 0.5) * (WORLD_SIZE - 8);
    const { gx, gz } = worldToGrid(wx, wz);
    const idx = gz * GRID_N + gx;
    if (worldData.riverMask[idx]) continue;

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
          gl_FragColor = vec4(flirIronbow(clamp(temp * 1.4 + 0.06, 0.0, 1.0)), 1.0);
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

        float ndl = max(0.28, dot(normalize(vNormal), uSunDir));
        vec3 col = baseCol * ndl * 1.15;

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

function buildBuildings() {
  for (const m of buildingMeshes) scene.remove(m);
  buildingMeshes = [];
  buildingCells = [];
  buildingStates = [];

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8f3326, roughness: 0.65 });

  for (const b of currentMission.buildings) {
    const g = new THREE.Group();
    const wy = sampleHeightWorld(b.x, b.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.6, 4.2), wallMat.clone());
    body.position.y = 1.8;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.5, 4), roofMat.clone());
    roof.position.y = 4.85;
    roof.rotation.y = Math.PI * 0.25;
    g.add(body, roof);
    g.position.set(b.x, wy - 0.3, b.z);
    scene.add(g);

    const { gx, gz } = worldToGrid(b.x, b.z);
    buildingMeshes.push(g);
    buildingCells.push(gz * GRID_N + gx);
    buildingStates.push({ hp: 100, destroyed: false, x: b.x, z: b.z });
  }
}

/* --- WOLUMETRYCZNE PŁOMIENIE CURL-NOISE --- */
function initFlames() {
  const p1 = new THREE.PlaneGeometry(3.2, 5.6);
  p1.translate(0, 2.6, 0);
  const p2 = p1.clone().rotateY(Math.PI * 0.5);
  const geom = new THREE.BufferGeometry();
  const pos1 = p1.attributes.position.array, pos2 = p2.attributes.position.array;
  const uv1 = p1.attributes.uv.array, uv2 = p2.attributes.uv.array;
  const idx1 = p1.index.array, idx2 = p2.index.array;

  const pos = new Float32Array(pos1.length + pos2.length);
  pos.set(pos1, 0); pos.set(pos2, pos1.length);
  const uvs = new Float32Array(uv1.length + uv2.length);
  uvs.set(uv1, 0); uvs.set(uv2, uv1.length);
  const idx = new Uint16Array(idx1.length + idx2.length);
  idx.set(idx1, 0);
  const off = pos1.length / 3;
  for (let i = 0; i < idx2.length; i++) idx[idx1.length + i] = idx2[i] + off;

  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: sharedUniforms.uTime, uViewMode: sharedUniforms.uViewMode },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying float vSeed;
      uniform float uTime;
      void main() {
        vUv = uv;
        vSeed = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.53;
        vec3 p = position;
        float flutter = sin(uTime * 11.0 + vSeed + uv.y * 5.0) * 0.45 * uv.y;
        p.x += flutter;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vSeed;
      uniform float uTime;
      uniform int uViewMode;
      void main() {
        if (uViewMode == 1) discard;
        float x = (vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        float turb = sin(y * 9.0 - uTime * 13.0 + vSeed) * 0.22 * y;
        float shape = 1.0 - smoothstep(0.0, 1.0 - y * 0.72, abs(x + turb));
        shape *= smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.65, 1.0, y));
        if (shape < 0.04) discard;
        vec3 col = mix(vec3(1.1, 0.25, 0.02), vec3(1.5, 1.15, 0.35), pow(shape, 1.4) * (1.0 - y * 0.5));
        gl_FragColor = vec4(col, shape * 0.78);
      }
    `
  });

  flameMesh = new THREE.InstancedMesh(geom, mat, MAX_FLAMES);
  flameMesh.count = 0;
  flameMesh.frustumCulled = false;
  scene.add(flameMesh);
}

const _flameDummy = new THREE.Object3D();
function updateFlamesFromState() {
  let count = 0;
  const stride = effectiveQuality === 'low' ? 3 : 2;
  for (let gz = 2; gz < GRID_N - 2 && count < MAX_FLAMES; gz += stride) {
    for (let gx = 2; gx < GRID_N - 2 && count < MAX_FLAMES; gx += stride) {
      const i = gz * GRID_N + gx;
      const tG = stateData[i * 4];
      const tC = crownData[i * 4];
      const tMax = Math.max(tG, tC);
      if (tMax < 88) continue;

      const wx = -HALF_WORLD + (gx + 0.5) * CELL_SIZE;
      const wz = -HALF_WORLD + (gz + 0.5) * CELL_SIZE;
      const wy = sampleHeightWorld(wx, wz);

      const fx = Math.min(FLUID_N - 1, (gx * FLUID_N / GRID_N) | 0);
      const fz = Math.min(FLUID_N - 1, (gz * FLUID_N / GRID_N) | 0);
      const fi = (fz * FLUID_N + fx) * 4;
      const wvx = (windData[fi] / 127.5 - 1.0) * 0.65;
      const wvz = (windData[fi + 1] / 127.5 - 1.0) * 0.65;

      const intensity = (tMax - 80) / 175;
      const isCrown = tC > tG && tC > 105;
      _flameDummy.position.set(wx, wy + (isCrown ? 3.2 : 0.1), wz);
      _flameDummy.rotation.set(wvz * 0.55, (gx * 17 + gz * 31) % 6.28, -wvx * 0.55);
      _flameDummy.scale.set(0.75 + intensity * 0.9, (isCrown ? 1.55 : 0.8) + intensity * 1.45, 0.75 + intensity * 0.9);
      _flameDummy.updateMatrix();
      flameMesh.setMatrixAt(count++, _flameDummy.matrix);
    }
  }
  flameMesh.count = count;
  flameMesh.instanceMatrix.needsUpdate = true;
}

/* --- CZĄSTECZKI DYMU, PARY I BALISTYCZNYCH ŻAGWI (SPOTTING) --- */
function initParticles() {
  const sGeom = new THREE.BufferGeometry();
  const sPos = new Float32Array(MAX_SMOKE * 3);
  const sCol = new Float32Array(MAX_SMOKE * 3);
  sGeom.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeom.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
  const sMat = new THREE.PointsMaterial({
    size: 7.5, vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false
  });
  smokePoints = new THREE.Points(sGeom, sMat);
  smokePoints.frustumCulled = false;
  scene.add(smokePoints);
  smokeData = {
    life: new Float32Array(MAX_SMOKE),
    vx: new Float32Array(MAX_SMOKE),
    vy: new Float32Array(MAX_SMOKE),
    vz: new Float32Array(MAX_SMOKE),
    cursor: 0
  };

  const eGeom = new THREE.BufferGeometry();
  const ePos = new Float32Array(MAX_EMBERS * 3);
  eGeom.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  const eMat = new THREE.PointsMaterial({
    color: 0xffaa33, size: 1.9, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
  });
  emberPoints = new THREE.Points(eGeom, eMat);
  emberPoints.frustumCulled = false;
  scene.add(emberPoints);
  emberData = {
    life: new Float32Array(MAX_EMBERS),
    vx: new Float32Array(MAX_EMBERS),
    vy: new Float32Array(MAX_EMBERS),
    vz: new Float32Array(MAX_EMBERS),
    temp: new Float32Array(MAX_EMBERS),
    cursor: 0
  };

  const arrowGeom = new THREE.ConeGeometry(0.65, 3.4, 4);
  arrowGeom.rotateX(Math.PI * 0.5);
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0x38d9f5, transparent: true, opacity: 0.85 });
  windArrows = new THREE.InstancedMesh(arrowGeom, arrowMat, 16 * 16);
  windArrows.visible = false;
  scene.add(windArrows);
}

function spawnSmoke(wx, wy, wz, vy, isSteam = false) {
  const idx = smokeData.cursor;
  smokeData.cursor = (idx + 1) % MAX_SMOKE;
  const p = smokePoints.geometry.attributes.position.array;
  const c = smokePoints.geometry.attributes.color.array;
  p[idx * 3] = wx; p[idx * 3 + 1] = wy; p[idx * 3 + 2] = wz;
  smokeData.vx[idx] = (Math.random() - 0.5) * 1.5;
  smokeData.vy[idx] = vy;
  smokeData.vz[idx] = (Math.random() - 0.5) * 1.5;
  smokeData.life[idx] = isSteam ? 2.4 : 4.5 + Math.random() * 3.5;
  const g = isSteam ? 0.92 : 0.16 + Math.random() * 0.16;
  c[idx * 3] = isSteam ? 0.94 : g * 1.15;
  c[idx * 3 + 1] = isSteam ? 0.96 : g;
  c[idx * 3 + 2] = isSteam ? 1.0 : g * 0.95;
}

function spawnSpottingEmber(ev) {
  const idx = emberData.cursor;
  emberData.cursor = (idx + 1) % MAX_EMBERS;
  const wx = -HALF_WORLD + (ev.gx + 0.5) * CELL_SIZE;
  const wz = -HALF_WORLD + (ev.gz + 0.5) * CELL_SIZE;
  const wy = sampleHeightWorld(wx, wz) + 5.5;
  const p = emberPoints.geometry.attributes.position.array;
  p[idx * 3] = wx; p[idx * 3 + 1] = wy; p[idx * 3 + 2] = wz;
  emberData.vx[idx] = ev.vx;
  emberData.vy[idx] = ev.vy;
  emberData.vz[idx] = ev.vz;
  emberData.temp[idx] = ev.temp;
  emberData.life[idx] = 6.5;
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

function updateParticlesAndFalling(dt) {
  const sPos = smokePoints.geometry.attributes.position.array;
  const emitBudget = Math.min(26, Math.floor(flameMesh.count * 0.08));
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (let k = 0; k < emitBudget; k++) {
    const fi = (Math.random() * flameMesh.count) | 0;
    flameMesh.getMatrixAt(fi, m);
    v.setFromMatrixPosition(m);
    spawnSmoke(v.x + (Math.random() - 0.5) * 2, v.y + 3.2, v.z + (Math.random() - 0.5) * 2, 4.5 + Math.random() * 5.0, false);
  }

  for (let i = 0; i < MAX_SMOKE; i++) {
    if (smokeData.life[i] <= 0) { sPos[i * 3 + 1] = -999; continue; }
    smokeData.life[i] -= dt;
    const x = sPos[i * 3], z = sPos[i * 3 + 2];
    const fx = Math.max(0, Math.min(FLUID_N - 1, Math.floor(((x + HALF_WORLD) / WORLD_SIZE) * FLUID_N)));
    const fz = Math.max(0, Math.min(FLUID_N - 1, Math.floor(((z + HALF_WORLD) / WORLD_SIZE) * FLUID_N)));
    const wi = (fz * FLUID_N + fx) * 4;
    const wvx = (windData[wi] / 127.5 - 1.0) * 16;
    const wvz = (windData[wi + 1] / 127.5 - 1.0) * 16;
    const wwz = (windData[wi + 2] / 255) * 14;

    sPos[i * 3] += (wvx + smokeData.vx[i]) * dt;
    sPos[i * 3 + 1] += (smokeData.vy[i] + wwz * 0.4) * dt;
    sPos[i * 3 + 2] += (wvz + smokeData.vz[i]) * dt;
  }
  smokePoints.geometry.attributes.position.needsUpdate = true;
  smokePoints.geometry.attributes.color.needsUpdate = true;

  const ePos = emberPoints.geometry.attributes.position.array;
  for (let i = 0; i < MAX_EMBERS; i++) {
    if (emberData.life[i] <= 0) { ePos[i * 3 + 1] = -999; continue; }
    emberData.life[i] -= dt;
    emberData.vy[i] -= 4.2 * dt;
    emberData.temp[i] -= 52 * dt;
    ePos[i * 3] += emberData.vx[i] * dt;
    ePos[i * 3 + 1] += emberData.vy[i] * dt;
    ePos[i * 3 + 2] += emberData.vz[i] * dt;

    const wx = ePos[i * 3], wy = ePos[i * 3 + 1], wz = ePos[i * 3 + 2];
    if (Math.abs(wx) > HALF_WORLD - 2 || Math.abs(wz) > HALF_WORLD - 2) {
      emberData.life[i] = 0;
      continue;
    }
    const groundY = sampleHeightWorld(wx, wz);
    if (wy <= groundY + 0.4) {
      emberData.life[i] = 0;
      if (emberData.temp[i] > 320) {
        const { gx, gz } = worldToGrid(wx, wz);
        queuedActions.push({ action: 'ignite', gx, gz, radius: 2, strength: 0.7 });
      }
    }
  }
  emberPoints.geometry.attributes.position.needsUpdate = true;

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
        queuedActions.push({ action: 'ignite', gx, gz, radius: 2, strength: 0.65 });
        fallingTrees.splice(k, 1);
      }
    }
    trunkInstanced.instanceMatrix.needsUpdate = true;
    crownInstanced.instanceMatrix.needsUpdate = true;
  }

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

/* --- ANIMOWANY SAMOLOT GAŚNICZY 3D (WODA / PHOS-CHEK) --- */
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
  audio.playTone(170, 95, 1.4, 'sawtooth', 0.09);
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
      queuedActions.push({ action: a.type, gx, gz, radius: 9, strength: 1.0 });
      for (let k = 0; k < 10; k++) {
        spawnSmoke(x + (Math.random() - 0.5) * 6, sampleHeightWorld(x, z) + 2, z + (Math.random() - 0.5) * 6, 4.5, true);
      }
      if (a.droppedCount === 2) audio.playTone(900, 220, 0.4, 'sine', 0.08);
    }
    if (a.dist > 170) {
      scene.remove(a.mesh);
      aircraftList.splice(i, 1);
    }
  }
}

/* ============================================================================
 * 7. MINIMAPA 2D, INTERAKCJA MYSZĄ I HUD
 * ========================================================================== */
const miniCanvas = document.getElementById('minimap-canvas');
const miniCtx = miniCanvas.getContext('2d');
const miniImg = miniCtx.createImageData(GRID_N, GRID_N);

function drawMinimap() {
  if (!worldData) return;
  const d = miniImg.data;
  for (let i = 0; i < GRID_N * GRID_N; i++) {
    const o = i * 4;
    const temp = Math.max(stateData[o], crownData[o]);
    const ch = stateData[o + 1];
    const ret = stateData[o + 3];

    if (worldData.riverMask[i]) {
      d[o] = 28; d[o + 1] = 95; d[o + 2] = 155; d[o + 3] = 255;
    } else if (temp > 55) {
      d[o] = 255;
      d[o + 1] = Math.min(255, Math.max(30, (temp - 55) * 1.4)) | 0;
      d[o + 2] = temp > 190 ? 180 : 10;
      d[o + 3] = 255;
    } else if (ret > 50) {
      d[o] = 205; d[o + 1] = 48; d[o + 2] = 42; d[o + 3] = 255;
    } else if (ch > 65) {
      d[o] = 36; d[o + 1] = 34; d[o + 2] = 34; d[o + 3] = 255;
    } else {
      const hShade = Math.min(45, worldData.heightMap[i] * 1.1) | 0;
      d[o] = 24 + hShade * 0.5;
      d[o + 1] = 66 + hShade;
      d[o + 2] = 32 + hShade * 0.4;
      d[o + 3] = 255;
    }
  }
  miniCtx.putImageData(miniImg, 0, 0);

  if (viewMode === 'tiles') {
    miniCtx.strokeStyle = 'rgba(56, 217, 245, 0.75)';
    miniCtx.lineWidth = 1;
    for (let tz = 0; tz < TILES_N; tz++) {
      for (let tx = 0; tx < TILES_N; tx++) {
        if (tileMaskData[tz * TILES_N + tx] > 0) {
          miniCtx.strokeRect(tx * TILE_SIZE, tz * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
      }
    }
  }

  for (const b of buildingStates) {
    const { gx, gz } = worldToGrid(b.x, b.z);
    miniCtx.fillStyle = b.destroyed ? '#ff3b3b' : '#38f59d';
    miniCtx.fillRect(gx - 2, gz - 2, 5, 5);
  }
}

miniCanvas.addEventListener('pointerdown', (e) => {
  const rect = miniCanvas.getBoundingClientRect();
  const nx = (e.clientX - rect.left) / rect.width;
  const nz = (e.clientY - rect.top) / rect.height;
  const wx = -HALF_WORLD + nx * WORLD_SIZE;
  const wz = -HALF_WORLD + nz * WORLD_SIZE;
  const deltaX = wx - controls.target.x;
  const deltaZ = wz - controls.target.z;
  controls.target.set(wx, sampleHeightWorld(wx, wz), wz);
  camera.position.x += deltaX;
  camera.position.z += deltaZ;
});

const raycaster = new THREE.Raycaster();
const mouseNDC = new THREE.Vector2();

function getTerrainHit(clientX, clientY) {
  if (!terrainMesh) return null;
  mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouseNDC, camera);
  const hits = raycaster.intersectObject(terrainMesh);
  return hits.length ? hits[0].point : null;
}

function spendBudget(cost) {
  if (budget === Infinity) return true;
  if (budget < cost) {
    showToast(`Za mało punktów! Wymagane: ${cost} pkt.`);
    return false;
  }
  budget -= cost;
  return true;
}

function applyToolAtPoint(pt, isDrag = false) {
  const { gx, gz } = worldToGrid(pt.x, pt.z);
  if (activeTool === 'inspect') {
    physicsWorker.postMessage({ type: 'inspect', gx, gz });
    return;
  }
  if (activeTool === 'ignite') {
    queuedActions.push({ action: 'ignite', gx, gz, radius: 5, strength: 1.0 });
    if (!isDrag) showToast('🔥 Wzniecono ogień / ogień zaporowy.');
  } else if (activeTool === 'water' && !isDrag) {
    if (!spendBudget(TOOL_COSTS.water)) return;
    spawnAircraftDrop(pt.x, pt.z, 'water');
    showToast('✈️ Samolot gaśniczy na kursie zrzutu wody!');
  } else if (activeTool === 'retardant' && !isDrag) {
    if (!spendBudget(TOOL_COSTS.retardant)) return;
    spawnAircraftDrop(pt.x, pt.z, 'retardant');
    showToast('🛩️ Zrzut czerwonego retardantu Phos-Chek!');
  } else if (activeTool === 'firebreak') {
    const cost = isDrag ? 8 : TOOL_COSTS.firebreak;
    if (!spendBudget(cost)) return;
    queuedActions.push({ action: 'firebreak', gx, gz, radius: 4, strength: 1.0 });
    if (!isDrag) audio.playTone(110, 75, 0.25, 'sawtooth', 0.08);
  } else if (activeTool === 'truck') {
    const cost = isDrag ? 8 : TOOL_COSTS.truck;
    if (!spendBudget(cost)) return;
    queuedActions.push({ action: 'water', gx, gz, radius: 5, strength: 0.85 });
    spawnSmoke(pt.x, pt.y + 1.5, pt.z, 3.2, true);
  }
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.shiftKey) return;
  const pt = getTerrainHit(e.clientX, e.clientY);
  if (!pt) return;
  isDraggingTool = true;
  lastDragWorld = pt.clone();
  applyToolAtPoint(pt, false);
});

window.addEventListener('pointermove', (e) => {
  if (e.target !== renderer.domElement) { cursorRing.visible = false; return; }
  const pt = getTerrainHit(e.clientX, e.clientY);
  if (!pt) { cursorRing.visible = false; return; }

  cursorRing.visible = true;
  cursorRing.position.set(pt.x, pt.y + 0.6, pt.z);
  const ringColors = {
    ignite: 0xff6b2b, water: 0x38d9f5, retardant: 0xff3b3b,
    firebreak: 0xf5b938, truck: 0x55e6c1, inspect: 0xffffff
  };
  cursorRing.material.color.setHex(ringColors[activeTool] || 0xffffff);

  if (activeTool === 'inspect') {
    const { gx, gz } = worldToGrid(pt.x, pt.z);
    physicsWorker.postMessage({ type: 'inspect', gx, gz });
  } else if (isDraggingTool && (activeTool === 'firebreak' || activeTool === 'ignite' || activeTool === 'truck')) {
    if (!lastDragWorld || pt.distanceTo(lastDragWorld) > 4.2) {
      applyToolAtPoint(pt, true);
      lastDragWorld = pt.clone();
    }
  }
});

window.addEventListener('pointerup', () => { isDraggingTool = false; lastDragWorld = null; });

const keysHeld = {};
window.addEventListener('keydown', (e) => {
  keysHeld[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); togglePause(); }
  const toolKeys = { Digit1: 'ignite', Digit2: 'water', Digit3: 'retardant', Digit4: 'firebreak', Digit5: 'truck', Digit6: 'inspect' };
  if (toolKeys[e.code]) selectTool(toolKeys[e.code]);
});
window.addEventListener('keyup', (e) => { keysHeld[e.code] = false; });

function selectTool(tool) {
  activeTool = tool;
  document.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
}

function setViewMode(mode) {
  viewMode = mode;
  const map = { normal: 0, flir: 1, wind: 2, tiles: 3 };
  sharedUniforms.uViewMode.value = map[mode] ?? 0;
  windArrows.visible = mode === 'wind';
  smokePoints.visible = mode !== 'flir';
  document.querySelectorAll('.view-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === mode));
  drawMinimap();
}

function togglePause() {
  paused = !paused;
  document.getElementById('btn-pause').textContent = paused ? '▶' : '⏸';
}

let toastTimer = null;
function showToast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function updateInspectorUI(d) {
  document.getElementById('insp-tile').textContent = `Kafel [${d.tx},${d.tz}] • ${d.active ? 'AKTYWNY' : 'ŚPI'}`;
  document.getElementById('insp-tg').textContent = `${d.tg.toFixed(0)}°C`;
  document.getElementById('insp-tu').textContent = `${d.tu.toFixed(0)}°C`;
  document.getElementById('insp-tc').textContent = `${d.tc.toFixed(0)}°C`;
  document.getElementById('insp-m').textContent = `${(d.mg * 100).toFixed(0)}%`;
  document.getElementById('insp-f').textContent = `${(d.fg * 100).toFixed(0)}% / ${(d.fc * 100).toFixed(0)}%`;
  document.getElementById('insp-w').textContent = `${(Math.hypot(d.vx, d.vz) * 3.6).toFixed(0)} km/h ↑${d.wz.toFixed(1)}`;
}

function syncWeatherSliders() {
  const ws = Number(document.getElementById('sl-wind-speed').value);
  const wd = Number(document.getElementById('sl-wind-dir').value);
  const rh = Number(document.getElementById('sl-rh').value);
  document.getElementById('val-wind-speed').textContent = `${ws} km/h`;
  document.getElementById('val-wind-dir').textContent = `${wd}°`;
  document.getElementById('val-rh').textContent = `${rh}%`;
  document.getElementById('wind-compass').style.transform = `rotate(${wd}deg)`;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  document.getElementById('stat-wind').textContent = `${ws} km/h → ${dirs[Math.round(wd / 45) % 8]}`;
  physicsWorker.postMessage({ type: 'env', windSpeed: ws, windDir: wd, rh });
}

function startMission(id) {
  currentMission = MISSIONS[id] || MISSIONS.sandbox;
  simEpoch++;
  workerReady = false;
  workerBusy = false;
  queuedActions = [];
  simClock = 0;
  peakPowerMW = 0;
  workerMsAvg = 0;
  missionFinished = false;
  budget = currentMission.budget;
  stormTimer = 16;
  weatherTimer = 26;

  for (const a of aircraftList) scene.remove(a.mesh);
  aircraftList = [];
  if (smokeData) smokeData.life.fill(0);
  if (emberData) emberData.life.fill(0);

  worldData = generateWorldData(currentMission);
  buildTerrain();
  buildForest();
  buildBuildings();

  document.getElementById('sl-wind-speed').value = currentMission.windSpeed;
  document.getElementById('sl-wind-dir').value = currentMission.windDir;
  document.getElementById('sl-rh').value = currentMission.rh;
  syncWeatherSliders();

  document.getElementById('mission-badge').textContent = currentMission.badge;
  document.getElementById('mission-title').textContent = currentMission.title;
  document.getElementById('mission-desc').textContent = currentMission.desc;
  document.getElementById('mission-progress-wrap').classList.toggle('hidden', currentMission.duration === 0);
  document.getElementById('menu-modal').classList.add('hidden');
  document.getElementById('summary-modal').classList.add('hidden');

  const initFires = currentMission.initialFires.map((f) => {
    const { gx, gz } = worldToGrid(f.x, f.z);
    return { gx, gz, r: f.r };
  });

  physicsWorker.postMessage({
    type: 'init',
    epoch: simEpoch,
    gridN: GRID_N,
    tileSize: TILE_SIZE,
    fluidN: FLUID_N,
    worldSize: WORLD_SIZE,
    seed: currentMission.seed,
    windSpeed: currentMission.windSpeed,
    windDir: currentMission.windDir,
    rh: currentMission.rh,
    heightMap: worldData.heightMap,
    slopeX: worldData.slopeX,
    slopeZ: worldData.slopeZ,
    riverMask: worldData.riverMask,
    speciesMap: worldData.speciesMap,
    fuelG: worldData.fuelG,
    fuelU: worldData.fuelU,
    fuelC: worldData.fuelC,
    initialFires: initFires
  });

  controls.target.set(0, 12, 0);
  camera.position.set(-135, 125, 165);
  showToast(`Scenariusz uruchomiony: ${currentMission.title}`);
}

function finishMission(won, reason) {
  missionFinished = true;
  paused = true;
  const survived = buildingStates.filter((b) => !b.destroyed).length;
  const burned = lastStats.burnedPct;

  let grade = 'F';
  if (won) {
    if (burned < 16 && survived === buildingStates.length) grade = 'S';
    else if (burned < 28) grade = 'A';
    else if (burned < 42) grade = 'B';
    else grade = 'C';
  }

  document.getElementById('sum-grade').textContent = grade;
  document.getElementById('sum-title').textContent = won ? 'Akcja zakończona sukcesem!' : 'Obrona przełamana';
  document.getElementById('sum-desc').textContent = reason;
  document.getElementById('sum-burned').textContent = `${burned.toFixed(1)}% (${lastStats.burnedHa.toFixed(1)} ha)`;
  document.getElementById('sum-buildings').textContent = buildingStates.length ? `${survived} / ${buildingStates.length}` : '—';
  document.getElementById('sum-peak').textContent = `${peakPowerMW.toFixed(1)} MW`;
  document.getElementById('sum-worker').textContent = `${workerMsAvg.toFixed(2)} ms`;
  document.getElementById('summary-modal').classList.remove('hidden');
}

/* ============================================================================
 * 8. PODPIĘCIE ZDARZEŃ DOM
 * ========================================================================== */
document.querySelectorAll('.tool-btn').forEach((b) => b.addEventListener('click', () => selectTool(b.dataset.tool)));
document.querySelectorAll('.view-btn').forEach((b) => b.addEventListener('click', () => setViewMode(b.dataset.view)));
document.getElementById('sl-wind-speed').addEventListener('input', syncWeatherSliders);
document.getElementById('sl-wind-dir').addEventListener('input', syncWeatherSliders);
document.getElementById('sl-rh').addEventListener('input', syncWeatherSliders);

document.getElementById('btn-pause').addEventListener('click', togglePause);
document.getElementById('btn-speed').addEventListener('click', (e) => {
  timeScale = timeScale === 1 ? 2 : (timeScale === 2 ? 4 : 1);
  e.target.textContent = `${timeScale}x`;
});
document.getElementById('btn-audio').addEventListener('click', (e) => {
  const on = audio.toggle();
  e.target.textContent = on ? '🔊' : '🔇';
});
document.getElementById('btn-reset').addEventListener('click', () => startMission(currentMission.id));
document.getElementById('btn-menu').addEventListener('click', () => document.getElementById('menu-modal').classList.remove('hidden'));
document.getElementById('btn-close-menu').addEventListener('click', () => document.getElementById('menu-modal').classList.add('hidden'));
document.getElementById('btn-sum-retry').addEventListener('click', () => { paused = false; startMission(currentMission.id); });
document.getElementById('btn-sum-menu').addEventListener('click', () => {
  document.getElementById('summary-modal').classList.add('hidden');
  document.getElementById('menu-modal').classList.remove('hidden');
});

document.querySelectorAll('.mission-card').forEach((card) => {
  card.addEventListener('click', () => { paused = false; startMission(card.dataset.mission); });
});

document.getElementById('btn-lightning').addEventListener('click', () => {
  const gx = 24 + ((Math.random() * (GRID_N - 48)) | 0);
  const gz = 24 + ((Math.random() * (GRID_N - 48)) | 0);
  queuedActions.push({ action: 'lightning', gx, gz, radius: 5 });
  showToast('⚡ Uderzenie pioruna w lesie!');
  audio.playTone(140, 38, 0.9, 'sawtooth', 0.2);
});

document.getElementById('sel-quality').addEventListener('change', (e) => {
  qualityMode = e.target.value;
  if (qualityMode !== 'auto') applyQuality(qualityMode);
});

function applyQuality(q) {
  if (effectiveQuality === q) return;
  effectiveQuality = q;
  bloomPass.enabled = q === 'ultra' || q === 'high';
  renderer.setPixelRatio(q === 'low' ? 1 : Math.min(window.devicePixelRatio, q === 'ultra' ? 2 : 1.5));
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

/* ============================================================================
 * 9. GŁÓWNA PĘTLA RENDERINGU (60 FPS, NIEZALEŻNA OD FIZYKI W WORKERZE)
 * ========================================================================== */
initFlames();
initParticles();
startMission('sandbox');

let prevTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - prevTime) * 0.001);
  prevTime = now;
  const simDt = paused ? 0 : rawDt * timeScale;

  const moveSpd = 95 * rawDt;
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  if (keysHeld.KeyW) { camera.position.addScaledVector(fwd, moveSpd); controls.target.addScaledVector(fwd, moveSpd); }
  if (keysHeld.KeyS) { camera.position.addScaledVector(fwd, -moveSpd); controls.target.addScaledVector(fwd, -moveSpd); }
  if (keysHeld.KeyD) { camera.position.addScaledVector(right, moveSpd); controls.target.addScaledVector(right, moveSpd); }
  if (keysHeld.KeyA) { camera.position.addScaledVector(right, -moveSpd); controls.target.addScaledVector(right, -moveSpd); }
  controls.update();

  if (workerReady && !workerBusy && !paused && freeStateBuf) {
    workerBusy = true;
    const actionsToSend = queuedActions;
    queuedActions = [];
    const sb = freeStateBuf, cb = freeCrownBuf, wb = freeWindBuf, tb = freeTileBuf;
    freeStateBuf = freeCrownBuf = freeWindBuf = freeTileBuf = null;

    physicsWorker.postMessage({
      type: 'step',
      epoch: simEpoch,
      dt: Math.min(0.14, rawDt * timeScale * 1.35),
      actions: actionsToSend,
      buildingCells,
      stateBuf: sb,
      crownBuf: cb,
      windBuf: wb,
      tileBuf: tb
    }, [sb, cb, wb, tb]);
  }

  if (!paused) {
    simClock += simDt;
    sharedUniforms.uTime.value += rawDt;
    updateParticlesAndFalling(simDt);
    updateAircraft(rawDt);
    audio.update(lastStats.totalPowerMW, Number(document.getElementById('sl-wind-speed').value), rawDt);

    const smokeHaze = Math.min(1.0, lastStats.totalPowerMW / 140);
    scene.background.setRGB(
      0.55 - smokeHaze * 0.24,
      0.71 - smokeHaze * 0.45,
      0.85 - smokeHaze * 0.65
    );
    scene.fog.color.copy(scene.background);

    if (currentMission.duration > 0 && !missionFinished) {
      budget += currentMission.regen * rawDt;

      if (currentMission.storm) {
        stormTimer -= simDt;
        if (stormTimer <= 0) {
          stormTimer = 18 + Math.random() * 14;
          const gx = 28 + ((Math.random() * (GRID_N - 56)) | 0);
          const gz = 28 + ((Math.random() * (GRID_N - 56)) | 0);
          queuedActions.push({ action: 'lightning', gx, gz, radius: 5 });
          showToast('⚡ Sucha burza! Nowe uderzenie pioruna!');
          audio.playTone(135, 35, 0.9, 'sawtooth', 0.18);
        }
        weatherTimer -= simDt;
        if (weatherTimer <= 0) {
          weatherTimer = 30;
          const newDir = (Number(document.getElementById('sl-wind-dir').value) + 35 + ((Math.random() * 45) | 0)) % 360;
          document.getElementById('sl-wind-dir').value = newDir;
          syncWeatherSliders();
          document.getElementById('forecast-event').textContent = 'Zmiana wiatru!';
          document.getElementById('forecast-text').textContent = `Wiatr skręcił na ${newDir}° — sprawdź flanki!`;
        }
      }

      const survived = buildingStates.filter((b) => !b.destroyed).length;
      if (currentMission.minBuildings && survived < currentMission.minBuildings) {
        finishMission(false, `Zniszczono zbyt wiele obiektów (ocalało ${survived}/${buildingStates.length}).`);
      } else if (currentMission.minForestPct && (100 - lastStats.burnedPct) < currentMission.minForestPct) {
        finishMission(false, `Spłonęło ponad ${(100 - currentMission.minForestPct)}% rezerwatu.`);
      } else if (simClock >= currentMission.duration) {
        finishMission(true, 'Utrzymano linie obrony do opanowania żywiołu!');
      }
    }
  }

  fpsFrames++;
  fpsAccum += rawDt;
  if (fpsAccum >= 0.4) {
    currentFPS = Math.round(fpsFrames / fpsAccum);
    fpsFrames = 0; fpsAccum = 0;

    if (qualityMode === 'auto') {
      if (currentFPS < 30 && effectiveQuality !== 'low') applyQuality('low');
      else if (currentFPS < 44 && effectiveQuality === 'ultra') applyQuality('high');
      else if (currentFPS > 54 && effectiveQuality === 'low') applyQuality('medium');
    }

    const mm = String(Math.floor(simClock / 60)).padStart(2, '0');
    const ss = String(Math.floor(simClock % 60)).padStart(2, '0');
    document.getElementById('stat-time').textContent = `${mm}:${ss}`;
    document.getElementById('stat-power').textContent = `${lastStats.totalPowerMW.toFixed(1)} MW`;
    document.getElementById('stat-burned').textContent = `${lastStats.burnedHa.toFixed(1)} ha (${lastStats.burnedPct.toFixed(1)}%)`;
    document.getElementById('stat-worker').textContent = `${lastStats.physicsMs.toFixed(1)} ms`;
    document.getElementById('stat-tiles').textContent = `${lastStats.activeTiles} / ${TILES_N * TILES_N}`;
    document.getElementById('stat-fps').textContent = `${currentFPS} • ${effectiveQuality.toUpperCase()}`;
    document.getElementById('mission-budget').textContent = budget === Infinity ? '∞ pkt' : `${Math.floor(budget)} pkt`;

    if (currentMission.duration > 0) {
      const rem = Math.max(0, currentMission.duration - simClock);
      const rm = String(Math.floor(rem / 60)).padStart(2, '0');
      const rs = String(Math.floor(rem % 60)).padStart(2, '0');
      const surv = buildingStates.filter((b) => !b.destroyed).length;
      document.getElementById('stat-buildings').textContent = `${surv}/${buildingStates.length}`;
      document.getElementById('stat-remaining').textContent = `${rm}:${rs}`;
      document.getElementById('mission-progress').style.width = `${Math.min(100, (simClock / currentMission.duration) * 100)}%`;
    }
  }

  composer.render();
}

requestAnimationFrame(animate);
