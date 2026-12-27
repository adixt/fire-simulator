import { AudioEngine } from './audio/engine.js';
import { GRID_N } from './config.js';
import { createAarRecorder } from './game/aar-recorder.js';
import { sampleDayCycle, sampleStaticDay } from './game/day-cycle.js';
import { createGroundFleet, findNearestWaterSource } from './game/ground-fleet.js';
import { GROUND_TOOLS, canCross, validateWorkPath } from './game/ground-route.js';
import { createMission } from './game/mission.js';
import { loadProgress, recordMissionResult } from './game/progress.js';
import { MISSIONS, createRandomMission } from './game/scenarios.js';
import { createSnapshotHandler } from './game/snapshot-effects.js';
import { createLightning, createStorm } from './game/storm.js';
import { createTools } from './game/tools.js';
import { createQualityController } from './render/quality.js';
import { createSceneLayers } from './render/scene-layers.js';
import { createSimulationTextures } from './render/simulation-textures.js';
import { createViewport } from './render/viewport.js';
import { HOTSPOT_TEMPERATURE_SPAN, VISIBLE_EMBER_HEAT } from './simulation/hotspots.js';
import { CROWN_TEMPERATURE_SPAN, SURFACE_TEMPERATURE_SPAN, T_AMB } from './simulation/temperature.js';
import { createWorkerClient } from './simulation/worker-client.js';
import { bindDemDrop } from './ui/dem-drop.js';
import { createHud } from './ui/hud.js';
import { bindMapInput } from './ui/map-input.js';
import { createMinimap } from './ui/minimap.js';
import { clearScenarioQuery, resolveInitialScenario, shareScenarioUrl } from './ui/scenario-share.js';
import { gridToWorld, sampleHeightWorld, worldToGrid } from './world/coordinates.js';
import { generateWorldData } from './world/generate.js';
import { sampleGround } from './world/ground-sample.js';
import { createDemScenario } from './world/heightmap-import.js';
import { findRiverLanes } from './world/river-lanes.js';
import { ROAD } from './world/terrain-types.js';

const VIEW_MODES = { normal: 0, flir: 1, wind: 2, tiles: 3 };
const DEFAULT_FLEET = { firebreak: 1, truck: 1, water: 1, retardant: Infinity, heli: 0 };
const SANDBOX_PRESETS = {
  valley: { title: 'Laboratorium — Dolina', canyon: false, storm: false, windSpeed: 18, windDir: 90, rh: 28, rain: 0, bridges: [-56, 56] },
  canyon: { title: 'Laboratorium — Kanion', canyon: true, storm: false, windSpeed: 26, windDir: 75, rh: 18, rain: 0, bridges: [] },
  drought: { title: 'Laboratorium — Susza', canyon: false, storm: false, windSpeed: 34, windDir: 90, rh: 12, rain: 0, bridges: [-56, 56] },
  storm: { title: 'Laboratorium — Burza', canyon: false, storm: true, windSpeed: 28, windDir: 120, rh: 20, rain: 20, bridges: [-56, 56] }
};
const SANDBOX_TEST_BUILDINGS = [
  { type: 'cabin', x: 64, z: -22 },
  { type: 'cabin', x: 74, z: -6 },
  { type: 'cabin', x: 68, z: 12 },
  { type: 'tower', x: 82, z: 22 },
  { type: 'tank', x: 76, z: 32 }
];

function collectRiverBanks(world) {
  const banks = [];
  for (let gz = 2; gz < GRID_N - 2; gz += 2) {
    for (let gx = 2; gx < GRID_N - 2; gx += 2) {
      const i = gz * GRID_N + gx;
      if (world.riverMask[i] || world.bridgeMask?.[i]) continue;
      const terrain = world.roadMask[i] ? ROAD : world.terrainMask[i];
      if (!canCross('truck', terrain)) continue;
      if (world.riverMask[i - 2] || world.riverMask[i + 2] || world.riverMask[i - GRID_N * 2] || world.riverMask[i + GRID_N * 2]) {
        const { x, z } = gridToWorld(gx, gz);
        banks.push({ x, z, gx, gz });
      }
    }
  }
  return banks;
}

export function startSimulator(canvas, minimapCanvas) {
  let world, riverLanes, riverBanks = [], cruiseAltitude, baseWeather, day, previousTime;
  let activeTool = 'ignite';
  let view = 'normal';
  let paused = false;
  let timeScale = 1;
  let dayCycleEnabled = false;
  let dayCycleElapsed = 0;
  let selectedUnitId = null;
  let hoverTruckPoint = null;
  let previewCache = { key: '', time: 0, approach: null, label: '', error: null };
  let currentScenarioConfig = MISSIONS.sandbox;
  let resumeAfterAar = false;
  let onSnapshot = () => {};

  const mission = createMission();
  const aarRecorder = createAarRecorder();
  const hud = createHud();
  const audio = new AudioEngine();
  const playTone = audio.playTone.bind(audio);
  const throttleSfx = (fn, minMs) => {
    let last = -Infinity;
    return (...args) => {
      const now = performance.now();
      if (now - last < minMs) return;
      last = now;
      fn(...args);
    };
  };
  const playWaterSpray = throttleSfx(intensity => audio.playWaterSpray(intensity), 320);
  const playBulldozerScrape = throttleSfx(() => audio.playBulldozerScrape(), 280);
  const playAirSplash = throttleSfx(isRetardant => audio.playAirSplash(isRetardant), 420);
  const worker = createWorkerClient({
    onSnapshot: snapshot => onSnapshot(snapshot),
    onInspect: hud.showInspection,
    onError: () => hud.showToast('Nie udało się uruchomić fizyki symulacji.')
  });
  const textures = createSimulationTextures(worker.initialBuffers);
  const { uniforms } = textures;
  const viewport = createViewport(canvas, uniforms);
  const sampleHeight = (x, z) => sampleHeightWorld(world, x, z);
  const sampleTerrain = (x, z) => sampleGround(world, textures, x, z);

  function findWaterPoint(wx, wz) {
    return findNearestWaterSource(wx, wz, riverBanks, mission.buildings, sampleTerrain);
  }

  const layers = createSceneLayers({
    scene: viewport.scene, uniforms, queueAction: worker.queue, sampleHeight, playTone,
    getRiverLanes: () => riverLanes,
    getCruiseAltitude: () => cruiseAltitude,
    getBridges: () => world?.bridges ?? [],
    findWaterPoint,
    sfx: { onWaterSpray: playWaterSpray, onAirSplash: playAirSplash }
  });
  const quality = createQualityController(level => {
    viewport.setQuality(level);
    layers.setQuality(level);
  });

  function findFireTarget(wx, wz, range) {
    if (!world) return null;
    const min = worldToGrid(wx - range, wz - range);
    const max = worldToGrid(wx + range, wz + range);
    const r2 = range * range;
    let bestEdge = null;
    let bestEdgeD2 = Infinity;
    let bestWarm = null;
    let bestWarmD2 = Infinity;
    let bestEmber = null;
    let bestEmberD2 = Infinity;
    for (let gz = min.gz; gz <= max.gz; gz++) {
      for (let gx = min.gx; gx <= max.gx; gx++) {
        const cell = gz * GRID_N + gx;
        if (world.riverMask[cell]) continue;
        const p = gridToWorld(gx, gz);
        const d2 = (p.x - wx) ** 2 + (p.z - wz) ** 2;
        if (d2 > r2) continue;
        const o = cell * 4;
        const temp = T_AMB + Math.max(
          (textures.stateData[o] * SURFACE_TEMPERATURE_SPAN) / 255,
          (textures.crownData[o] * CROWN_TEMPERATURE_SPAN) / 255
        );
        if (temp >= 180 && d2 < bestEdgeD2) {
          bestEdgeD2 = d2;
          bestEdge = { x: p.x, z: p.z, gx, gz, temp };
        } else if (temp >= 125 && d2 < bestWarmD2) {
          bestWarmD2 = d2;
          bestWarm = { x: p.x, z: p.z, gx, gz, temp };
        }
        const ember = (textures.crownData[o + 2] * HOTSPOT_TEMPERATURE_SPAN) / 255;
        if (ember >= VISIBLE_EMBER_HEAT && d2 < bestEmberD2) {
          bestEmberD2 = d2;
          bestEmber = { x: p.x, z: p.z, gx, gz, temp: T_AMB + ember };
        }
      }
    }
    return bestEdge ?? bestWarm ?? bestEmber;
  }

  function findDryTarget(wx, wz, range) {
    if (!world) return null;
    const min = worldToGrid(wx - range, wz - range);
    const max = worldToGrid(wx + range, wz + range);
    const r2 = range * range;
    const activeBuildings = mission.buildings.filter(b => !b.destroyed);
    let best = null;
    let bestScore = Infinity;
    for (let gz = min.gz; gz <= max.gz; gz++) {
      for (let gx = min.gx; gx <= max.gx; gx++) {
        const cell = gz * GRID_N + gx;
        if (world.riverMask[cell] || world.roadMask[cell] || world.terrainMask[cell]) continue;
        const p = gridToWorld(gx, gz);
        const d2 = (p.x - wx) ** 2 + (p.z - wz) ** 2;
        if (d2 > r2) continue;
        const o = cell * 4;
        if (textures.crownData[o + 3] <= 26) continue;
        const ret = textures.stateData[o + 3];
        const moist = textures.stateData[o + 2];
        if (ret >= 90 || moist >= 92) continue;
        const temp = T_AMB + Math.max(
          (textures.stateData[o] * SURFACE_TEMPERATURE_SPAN) / 255,
          (textures.crownData[o] * CROWN_TEMPERATURE_SPAN) / 255
        );
        if (temp >= 120) continue;
        let buildingBonus = 0;
        for (const b of activeBuildings) {
          const bd = Math.hypot(p.x - b.x, p.z - b.z);
          if (bd <= 24) {
            buildingBonus = Math.max(buildingBonus, 45 - bd);
          }
        }
        const score = moist * 1.1 + Math.sqrt(d2) * 0.45 - buildingBonus;
        if (score < bestScore) {
          bestScore = score;
          best = { x: p.x, z: p.z, gx, gz, temp };
        }
      }
    }
    return best;
  }

  const groundFleet = createGroundFleet({
    sampleGround: sampleTerrain,
    queueAction: worker.queue,
    onWork: unit => {
      if (unit.tool === 'truck') {
        const { gx, gz } = worldToGrid(unit.x, unit.z);
        const o = (gz * GRID_N + gx) * 4;
        const heat = T_AMB + Math.max(
          (textures.stateData[o] * SURFACE_TEMPERATURE_SPAN) / 255,
          (textures.crownData[o] * CROWN_TEMPERATURE_SPAN) / 255
        );
        if (heat >= 140) {
          layers.particles.spawnWaterSplash(unit.x, sampleHeight(unit.x, unit.z), unit.z, heat);
        } else {
          layers.particles.spawnSmoke(unit.x, sampleHeight(unit.x, unit.z) + 1.5, unit.z, 3.2, true);
        }
        playWaterSpray(0.75);
      } else {
        layers.particles.spawnDirtDust(unit.x, sampleHeight(unit.x, unit.z), unit.z);
        playBulldozerScrape();
      }
    },
    findFireTarget,
    findDryTarget,
    findWaterPoint,
    onCannonFire: (_unit, target) => {
      layers.particles.spawnWaterSplash(target.x, sampleHeight(target.x, target.z), target.z, target.temp ?? 0);
      playWaterSpray(target.prewet ? 0.6 : 1.0);
    },
    onAlert: (unit, kind) => {
      const focus = { x: unit.x, z: unit.z };
      if (kind === 'no-water') hud.showToast(`⚠️ ${unit.label}: brak bezpiecznej drogi do wody!`, { focus });
      else if (kind === 'cut-off') hud.showToast(`🔥 ${unit.label} odcięty przez ogień!`, { focus });
      else if (kind === 'retreat') hud.showToast(`↩️ ${unit.label} wycofuje się przed ogniem!`, { focus });
      refreshUnits();
      drawMinimap();
    }
  });
  let lastCamTarget = { x: 0, z: 0 };
  const minimap = createMinimap(minimapCanvas, {
    onNavigate: (x, z) => {
      viewport.moveTarget(x, sampleHeight(x, z), z);
      drawMinimap();
    }
  });
  const drawMinimap = () => {
    const cam = viewport.getCameraMarker();
    lastCamTarget = { x: cam.x, z: cam.z };
    minimap.draw(
      world, textures, mission.buildings, view, groundFleet.units, selectedUnitId,
      {
        camera: cam,
        aircraft: layers.aircraft.getActiveMarkers(),
        helicopters: layers.helicopters.getActiveMarkers()
      }
    );
  };
  const syncContextBar = () => hud.showContextBar(activeTool, selectedUnitId ? groundFleet.units.get(selectedUnitId) : null);
  const refreshUnits = () => {
    const aircraftFleet = layers.aircraft.fleetStatus;
    const groundSummary = groundFleet.getSummary();
    const heliFleet = layers.helicopters.fleetStatus;
    hud.showUnits(
      layers.aircraft.waterStatus,
      groundFleet.units,
      aircraftFleet,
      groundSummary,
      Boolean(mission.scenario.truckWaterTank),
      heliFleet,
      selectedUnitId
    );
    hud.updateToolStates(mission.budget, aircraftFleet, groundSummary, heliFleet);
    syncContextBar();
  };

  onSnapshot = createSnapshotHandler({
    textures, mission, layers, hud, playTone, quality, sampleHeight, drawMinimap,
    aarRecorder, captureFrame: minimap.captureFrame
  });

  const getMaxDropLength = () => mission.scenario.maxDropLength ?? Infinity;
  const tools = createTools({
    spend: mission.spend, queue: worker.queue, inspect: worker.inspect,
    spawnAircraft: layers.aircraft.spawnAircraftDrop, canDispatchAircraft: layers.aircraft.canDispatch,
    groundFleet, showToast: hud.showToast, getMaxDropLength,
    dispatchHelicopter: layers.helicopters.dispatch,
    canDispatchHelicopter: layers.helicopters.canDispatch,
    getSelectedUnitId: () => selectedUnitId,
    isCampaign: () => mission.scenario.duration > 0,
    onGroundDispatched: () => {
      layers.groundVehicles.update(groundFleet.units);
      refreshUnits();
      drawMinimap();
    },
    sfx: {
      onTruckDispatch: () => audio.playSirenBlip(),
      onHeliDispatch: () => audio.playHeliChop()
    }
  });
  const strikeLightning = action => {
    worker.queue(action);
    layers.lightning.strike(action.gx, action.gz);
  };
  const storm = createStorm({
    onLightning(action) {
      strikeLightning(action);
      hud.showToast('⚡ Sucha burza! Nowe uderzenie pioruna!', { focus: gridToWorld(action.gx, action.gz) });
      playTone(135, 35, 0.9, 'sawtooth', 0.18);
    },
    onWindChange(direction) {
      hud.showWindShift(direction);
      baseWeather = hud.readWeather();
      hud.showWeather(baseWeather);
    }
  });

  function previewGroundOrder(tool, points, { append = false } = {}) {
    if (!tool || !points || !world) {
      layers.unitOverlays.hideApproach();
      previewCache.key = '';
      return { valid: true, hint: '' };
    }
    const workCheck = validateWorkPath(tool, points, sampleTerrain);
    if (!workCheck.ok) {
      layers.unitOverlays.hideApproach();
      return { valid: false, hint: workCheck.error };
    }
    let workLength = 0;
    for (let i = 1; i < points.length; i++) {
      workLength += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    }
    const startCell = worldToGrid(points[0].x, points[0].z);
    const key = `${tool}:${startCell.gx},${startCell.gz}:${selectedUnitId ?? ''}:${append ? 1 : 0}`;
    const now = performance.now();
    if (key !== previewCache.key || now - previewCache.time > 120) {
      const opts = {};
      if (selectedUnitId) opts.preferredUnitId = selectedUnitId;
      if (append) opts.append = true;
      const plan = groundFleet.prepare(tool, [points[0]], Object.keys(opts).length ? opts : undefined);
      previewCache = {
        key,
        time: now,
        approach: plan.error || !plan.workStart ? null : plan.path.slice(0, plan.workStart + 1),
        label: plan.label ?? '',
        error: plan.error ?? null
      };
    }
    if (previewCache.error) {
      layers.unitOverlays.hideApproach();
      return { valid: false, hint: previewCache.error };
    }
    if (previewCache.approach?.length >= 2) {
      layers.unitOverlays.showApproach(previewCache.approach, tool);
    } else {
      layers.unitOverlays.hideApproach();
    }
    const baseCost = GROUND_TOOLS[tool].baseCost;
    const cost = baseCost + 8 * Math.ceil(workLength / 5);
    const prefix = previewCache.label ? `${previewCache.label} • ` : '';
    const queuePrefix = append ? '📋 Kolejka • ' : '';
    return { valid: true, hint: `${queuePrefix}${prefix}${Math.round(workLength)} m • ${cost} pkt` };
  }

  function toggleUnitPrewet(unitId) {
    const unit = groundFleet.units.get(unitId);
    if (!unit || unit.tool !== 'truck') return;
    const enabled = groundFleet.setUnitPrewet(unitId, !unit.prewet);
    hud.showToast(`💦 ${unit.label}: zraszanie prewencyjne ${enabled ? 'WŁĄCZONE' : 'WYŁĄCZONE'}.`);
    refreshUnits();
  }

  function cycleUnit(dir = 1, toolFilter = null) {
    const ids = toolFilter
      ? [...groundFleet.units.entries()].filter(([, u]) => u.tool === toolFilter).map(([id]) => id)
      : [...groundFleet.units.keys()];
    if (!ids.length) {
      if (toolFilter) {
        selectTool(toolFilter);
        hud.showToast('Brak aktywnych jednostek tego typu — wybrano narzędzie.');
      }
      return;
    }
    const idx = selectedUnitId ? ids.indexOf(selectedUnitId) : -1;
    const nextId = idx === -1
      ? (dir > 0 ? ids[0] : ids[ids.length - 1])
      : ids[(idx + dir + ids.length) % ids.length];
    selectedUnitId = nextId;
    const unit = groundFleet.units.get(nextId);
    viewport.moveTarget(unit.x, sampleHeight(unit.x, unit.z), unit.z);
    if (activeTool !== unit.tool) {
      activeTool = unit.tool;
      hud.selectTool(unit.tool);
    }
    refreshUnits();
    drawMinimap();
  }

  function focusNearestThreat() {
    const threatened = mission.buildings.find(b => b.threatened && !b.destroyed);
    if (threatened) {
      viewport.moveTarget(threatened.x, sampleHeight(threatened.x, threatened.z), threatened.z);
      drawMinimap();
      return;
    }
    let bestFire = null;
    let bestFireTemp = 0;
    let bestEmber = null;
    let bestEmberHeat = 0;
    for (let gz = 2; gz < GRID_N - 2; gz += 4) {
      for (let gx = 2; gx < GRID_N - 2; gx += 4) {
        const o = (gz * GRID_N + gx) * 4;
        const temp = T_AMB + Math.max(
          (textures.stateData[o] * SURFACE_TEMPERATURE_SPAN) / 255,
          (textures.crownData[o] * CROWN_TEMPERATURE_SPAN) / 255
        );
        if (temp >= 180 && temp > bestFireTemp) {
          bestFireTemp = temp;
          bestFire = { gx, gz };
        }
        const ember = (textures.crownData[o + 2] * HOTSPOT_TEMPERATURE_SPAN) / 255;
        if (ember >= VISIBLE_EMBER_HEAT && ember > bestEmberHeat) {
          bestEmberHeat = ember;
          bestEmber = { gx, gz };
        }
      }
    }
    const target = bestFire ?? bestEmber;
    if (!target) {
      hud.showToast('Brak aktywnych zagrożeń na mapie.');
      return;
    }
    const p = gridToWorld(target.gx, target.gz);
    viewport.moveTarget(p.x, sampleHeight(p.x, p.z), p.z);
    drawMinimap();
  }

  const { keysHeld, cancelGesture } = bindMapInput(canvas, {
    scene: viewport.scene, camera: viewport.camera, getTerrain: () => layers.terrain.mesh,
    getTool: () => activeTool, useTool: tools.use, airDrop: tools.airDrop, groundOrder: tools.groundOrder,
    dropPreview: layers.dropPreview, groundPreview: layers.groundPreview, selectTool, togglePause,
    previewGroundOrder,
    getMaxDropLength,
    onCursorHint: hud.showCursorHint,
    onHoverPoint: pt => { hoverTruckPoint = pt; },
    onEscape: () => {
      if (!selectedUnitId) return;
      selectedUnitId = null;
      refreshUnits();
      drawMinimap();
    },
    onCenterCamera: () => {
      viewport.centerCamera();
      drawMinimap();
    },
    onTogglePrewet: () => {
      if (selectedUnitId) toggleUnitPrewet(selectedUnitId);
    },
    onCycleUnit: (dir = 1) => cycleUnit(dir),
    onCycleUnitGroup: tool => cycleUnit(1, tool),
    onToggleFlir: () => selectView(view === 'flir' ? 'normal' : 'flir'),
    onFocusThreat: () => focusNearestThreat(),
    getPickableUnits: () => layers.groundVehicles.getPickables(),
    onPickUnit: (unitId, { keepSelected = false } = {}) => {
      const unit = groundFleet.units.get(unitId);
      if (!unit) return;
      if (keepSelected) {
        selectedUnitId = unitId;
        if (activeTool !== unit.tool) {
          activeTool = unit.tool;
          hud.selectTool(unit.tool);
        }
        refreshUnits();
        drawMinimap();
      } else {
        focusUnit(unitId);
      }
    }
  });

  function setPaused(value) {
    paused = value;
    hud.setPaused(value);
  }
  function togglePause() { setPaused(!paused); }
  function selectTool(tool) {
    if (tool !== activeTool) cancelGesture();
    if (selectedUnitId && groundFleet.units.get(selectedUnitId)?.tool !== tool) {
      selectedUnitId = null;
      refreshUnits();
      drawMinimap();
    }
    activeTool = tool;
    hud.selectTool(tool);
    syncContextBar();
  }
  function selectView(mode) {
    view = mode;
    uniforms.uViewMode.value = VIEW_MODES[mode];
    viewport.setThermalView(mode === 'flir');
    viewport.setDaylight(day, mission.stats.totalPowerMW);
    layers.setViewMode(mode);
    hud.selectView(mode);
    drawMinimap();
  }
  function currentDay() {
    return dayCycleEnabled
      ? sampleDayCycle(dayCycleElapsed, baseWeather, mission.scenario.startHour)
      : sampleStaticDay(baseWeather);
  }
  function currentEnv() {
    return { ...day.weather, rain: (baseWeather?.rain ?? 0) / 100 };
  }
  function syncForecast() {
    const showDynamic = Boolean(mission.scenario.storm || mission.scenario.windShifts);
    hud.showForecast(mission.scenario, baseWeather, showDynamic ? storm.getForecast() : null);
  }
  function setDayCycle(enabled) {
    dayCycleEnabled = Boolean(enabled);
    day = currentDay();
    hud.showDayCycle(day);
    worker.setEnvironment(currentEnv());
    viewport.setDaylight(day, mission.stats.totalPowerMW);
  }
  function updateWeather() {
    baseWeather = hud.readWeather();
    hud.showWeather(baseWeather);
    day = currentDay();
    hud.showDayCycle(day);
    syncForecast();
    worker.setEnvironment(currentEnv());
  }
  function focusUnit(unitId) {
    const unit = groundFleet.units.get(unitId);
    if (!unit) return;
    if (selectedUnitId === unitId) {
      selectedUnitId = null;
    } else {
      selectedUnitId = unitId;
      viewport.moveTarget(unit.x, sampleHeight(unit.x, unit.z), unit.z);
      if (activeTool !== unit.tool) {
        activeTool = unit.tool;
        hud.selectTool(unit.tool);
      }
    }
    refreshUnits();
    drawMinimap();
  }
  function stopOrRecallUnit(unitId) {
    const unit = groundFleet.units.get(unitId);
    if (!unit) return;
    if (unit.status === 'idle') {
      groundFleet.recallUnit(unitId);
      if (selectedUnitId === unitId) selectedUnitId = null;
      hud.showToast(`↩️ ${unit.label} wrócił do bazy.`);
    } else {
      groundFleet.cancelUnit(unitId);
      hud.showToast(`⏹️ Przerwano zadanie: ${unit.label}.`);
    }
    layers.groundVehicles.update(groundFleet.units);
    refreshUnits();
    drawMinimap();
  }
  function chooseScenario(scenarioConfig) {
    setPaused(false);
    startScenario(scenarioConfig);
  }
  function startScenario(scenarioConfig) {
    const prevDefaultDayCycle = Boolean(currentScenarioConfig?.defaultDayCycle);
    currentScenarioConfig = scenarioConfig ?? MISSIONS.sandbox;
    const scenario = mission.start(currentScenarioConfig);
    const limits = scenario.fleet ?? DEFAULT_FLEET;
    dayCycleElapsed = 0;
    if (scenario.defaultDayCycle) {
      dayCycleEnabled = true;
      hud.setDayCycleChecked(true);
    } else if (prevDefaultDayCycle) {
      dayCycleEnabled = false;
      hud.setDayCycleChecked(false);
    }
    selectedUnitId = null;
    hoverTruckPoint = null;
    previewCache.key = '';
    resumeAfterAar = false;
    aarRecorder.reset();
    cancelGesture();
    storm.reset();
    groundFleet.clear();
    groundFleet.configure({
      limits,
      enablePathfinding: Boolean(scenario.fleet),
      enableTruckCannon: Boolean(scenario.truckCannon),
      enableWaterTank: Boolean(scenario.truckWaterTank)
    });
    layers.clear();
    layers.aircraft.setLimits({ water: limits.water, retardant: limits.retardant });
    layers.helicopters.setLimit(limits.heli ?? 0);
    textures.clear();

    world = generateWorldData(scenario);
    riverLanes = findRiverLanes(world);
    riverBanks = collectRiverBanks(world);
    cruiseAltitude = world.heightMap.reduce((highest, height) => Math.max(highest, height), 0) + 28;
    layers.rebuild(scenario, world, quality.effective);
    drawMinimap();
    aarRecorder.record(0, mission.stats, minimap.captureFrame);

    hud.showMission(scenario);
    selectTool(scenario.duration > 0 ? 'truck' : 'ignite');
    baseWeather = hud.readWeather();
    day = currentDay();
    hud.showDayCycle(day);
    syncForecast();
    hud.showTelemetry(mission, quality);
    refreshUnits();
    worker.start(scenario, world, currentEnv());
    viewport.setDaylight(day, mission.stats.totalPowerMW);
    viewport.centerCamera();
    hud.showToast(`Scenariusz uruchomiony: ${scenario.title}`);
  }

  hud.bind({
    selectTool, selectView, updateWeather, setDayCycle, togglePause, focusUnit, stopOrRecallUnit, toggleUnitPrewet,
    cycleSpeed: () => (timeScale = timeScale === 4 ? 1 : timeScale * 2),
    toggleAudio: () => audio.toggle(),
    setVolume: volume => audio.setVolume(volume),
    resetMission: () => startScenario(currentScenarioConfig),
    retryMission: () => chooseScenario(currentScenarioConfig),
    chooseMission(id) {
      clearScenarioQuery();
      chooseScenario(MISSIONS[id] ?? MISSIONS.sandbox);
    },
    startRandomMission() {
      clearScenarioQuery();
      chooseScenario(createRandomMission());
    },
    openAar() {
      resumeAfterAar = !paused && !mission.finished;
      setPaused(true);
      aarRecorder.finalize(mission.elapsed, mission.stats, minimap.captureFrame);
      hud.showSummary({
        won: null, grade: mission.scenario.duration ? '…' : '★',
        reason: 'Podgląd przebiegu pożaru i tempa rozprzestrzeniania.',
        survived: mission.buildings.filter(b => !b.destroyed).length, total: mission.buildings.length,
        burned: mission.stats.burnedPct, burnedHa: mission.stats.burnedHa,
        peakPower: mission.stats.totalPowerMW, averageWorkerMs: mission.stats.physicsMs
      }, aarRecorder.summarize(), { canContinue: !mission.finished });
    },
    continueMission() {
      if (resumeAfterAar) setPaused(false);
      resumeAfterAar = false;
    },
    shareScenario: () => shareScenarioUrl(mission.scenario, baseWeather, hud.showToast),
    clickToast() {
      const target = hud.consumeToastFocus();
      if (!target) return;
      viewport.moveTarget(target.x, sampleHeight(target.x, target.z), target.z);
      drawMinimap();
    },
    triggerLightning() {
      const action = createLightning(24);
      strikeLightning(action);
      hud.showToast('⚡ Uderzenie pioruna w lesie!', { focus: gridToWorld(action.gx, action.gz) });
      playTone(140, 38, 0.9, 'sawtooth', 0.2);
    },
    applyPreset(name) {
      const preset = SANDBOX_PRESETS[name];
      if (!preset) return;
      chooseScenario({
        ...MISSIONS.sandbox,
        ...preset,
        seed: currentScenarioConfig.seed,
        buildings: currentScenarioConfig.buildings ?? []
      });
    },
    randomizeSeed() {
      const seed = 1000 + Math.floor(Math.random() * 999000);
      chooseScenario({ ...currentScenarioConfig, seed });
    },
    extinguishAll() {
      worker.queue({ action: 'extinguishAll' });
      layers.particles.clear();
      hud.showToast('💧 Ugaszono cały pożar i żar w pniach.');
    },
    clearUnits() {
      groundFleet.clear();
      layers.aircraft.clear();
      layers.helicopters.clear();
      layers.unitOverlays.clear();
      layers.groundVehicles.update(groundFleet.units);
      selectedUnitId = null;
      refreshUnits();
      drawMinimap();
      hud.showToast('🧹 Wyczyszczono wszystkie jednostki.');
    },
    toggleSandboxBuildings() {
      if (mission.scenario.duration > 0) return;
      const hasBuildings = (currentScenarioConfig.buildings?.length ?? 0) > 0;
      chooseScenario({
        ...currentScenarioConfig,
        buildings: hasBuildings ? [] : SANDBOX_TEST_BUILDINGS
      });
    },
    selectQuality: quality.select
  });

  bindDemDrop({
    overlay: document.getElementById('dem-drop-overlay'),
    input: document.getElementById('input-dem'),
    onImport: dem => chooseScenario(createDemScenario(MISSIONS.sandbox, dem)),
    onError: hud.showToast
  });

  function animate(now) {
    requestAnimationFrame(animate);
    const frameDt = Math.max(0, (now - previousTime) * 0.001);
    const rawDt = Math.min(0.05, frameDt);
    previousTime = now;
    viewport.updateCamera(rawDt, keysHeld);
    layers.updateAmbient(rawDt, mission.buildings, now);

    if (!paused) {
      const simDt = rawDt * timeScale;
      const rainAmt = (baseWeather?.rain ?? 0) / 100;
      mission.advance(simDt, rawDt);
      if ((mission.scenario.storm || mission.scenario.windShifts) && !mission.finished) {
        storm.tick(simDt, baseWeather.windDir, { lightning: Boolean(mission.scenario.storm), windShifts: true });
      }
      if (dayCycleEnabled) dayCycleElapsed += simDt;
      day = currentDay();
      worker.step(Math.min(0.14, simDt * 1.35), mission.buildingCells, currentEnv());
      uniforms.uTime.value += rawDt;
      groundFleet.update(simDt);
      layers.updateSimulation(simDt, textures.windData, groundFleet.units, uniforms.uTime.value);
      layers.rain.update(simDt, rainAmt, day.weather.windSpeed, day.weather.windDir, viewport.getCameraMarker());
      audio.update(mission.stats.totalPowerMW, day.weather.windSpeed, rawDt, rainAmt);
      viewport.setDaylight(day, mission.stats.totalPowerMW);
      const result = mission.evaluate();
      if (result) {
        setPaused(true);
        const saved = recordMissionResult(mission.scenario.id, result, mission.elapsed);
        if (saved.improved) hud.showMissionProgress(saved.all);
        aarRecorder.finalize(mission.elapsed, mission.stats, minimap.captureFrame);
        hud.showSummary(result, aarRecorder.summarize(), { canContinue: false, isNewRecord: saved.improved });
      }
    } else if (world) {
      const cam = viewport.getCameraMarker();
      if (Math.hypot(cam.x - lastCamTarget.x, cam.z - lastCamTarget.z) > 0.5) {
        drawMinimap();
      }
    }

    layers.groundVehicles.update(groundFleet.units, uniforms.uTime.value);
    layers.unitOverlays.update(groundFleet.units, selectedUnitId, hoverTruckPoint);

    if (quality.tick(Math.min(5, frameDt))) {
      hud.showDayCycle(day);
      syncForecast();
      hud.showTelemetry(mission, quality);
      refreshUnits();
    }
    viewport.render();
  }

  hud.showMissionProgress(loadProgress());
  startScenario(resolveInitialScenario(window.location.search));
  previousTime = performance.now();
  requestAnimationFrame(animate);
}
