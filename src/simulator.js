import { AudioEngine } from './audio/engine.js';
import { GRID_N } from './config.js';
import { createAarRecorder } from './game/aar-recorder.js';
import { sampleDayCycle, sampleStaticDay } from './game/day-cycle.js';
import { createGroundFleet } from './game/ground-fleet.js';
import { canCross, validateWorkPath } from './game/ground-route.js';
import { createMission } from './game/mission.js';
import { MISSIONS } from './game/scenarios.js';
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
const DEFAULT_FLEET = { firebreak: 1, truck: 1, water: 1, retardant: Infinity };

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
  let currentScenarioConfig = MISSIONS.sandbox;
  let resumeAfterAar = false;
  let onSnapshot = () => {};

  const mission = createMission();
  const aarRecorder = createAarRecorder();
  const hud = createHud();
  const audio = new AudioEngine();
  const playTone = audio.playTone.bind(audio);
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
  const layers = createSceneLayers({
    scene: viewport.scene, uniforms, queueAction: worker.queue, sampleHeight, playTone,
    getRiverLanes: () => riverLanes,
    getCruiseAltitude: () => cruiseAltitude,
    getBridges: () => world?.bridges ?? []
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
    let bestTemp = null;
    let bestHot = -Infinity;
    let bestEmber = null;
    let bestEmberHeat = VISIBLE_EMBER_HEAT;
    for (let gz = min.gz; gz <= max.gz; gz++) {
      for (let gx = min.gx; gx <= max.gx; gx++) {
        const cell = gz * GRID_N + gx;
        if (world.riverMask[cell]) continue;
        const p = gridToWorld(gx, gz);
        if ((p.x - wx) ** 2 + (p.z - wz) ** 2 > r2) continue;
        const o = cell * 4;
        const temp = T_AMB + Math.max(
          (textures.stateData[o] * SURFACE_TEMPERATURE_SPAN) / 255,
          (textures.crownData[o] * CROWN_TEMPERATURE_SPAN) / 255
        );
        if (temp >= 125 && temp > bestHot) {
          bestHot = temp;
          bestTemp = { x: p.x, z: p.z, gx, gz };
        }
        const ember = (textures.crownData[o + 2] * HOTSPOT_TEMPERATURE_SPAN) / 255;
        if (ember >= bestEmberHeat) {
          bestEmberHeat = ember;
          bestEmber = { x: p.x, z: p.z, gx, gz };
        }
      }
    }
    return bestTemp ?? bestEmber;
  }

  function findWaterPoint(wx, wz) {
    let best = null;
    let shortest = Infinity;
    for (const bank of riverBanks) {
      const dist2 = (bank.x - wx) ** 2 + (bank.z - wz) ** 2;
      if (dist2 >= shortest) continue;
      if (sampleTerrain(bank.x, bank.z).heat >= 220) continue;
      shortest = dist2;
      best = bank;
    }
    return best;
  }

  const groundFleet = createGroundFleet({
    sampleGround: sampleTerrain,
    queueAction: worker.queue,
    onWork: unit => {
      if (unit.tool === 'truck') layers.particles.spawnSmoke(unit.x, sampleHeight(unit.x, unit.z) + 1.5, unit.z, 3.2, true);
    },
    findFireTarget,
    findWaterPoint,
    onCannonFire: (_unit, target) => {
      layers.particles.spawnWaterSplash(target.x, sampleHeight(target.x, target.z), target.z);
    }
  });
  const minimap = createMinimap(minimapCanvas, {
    onNavigate: (x, z) => viewport.moveTarget(x, sampleHeight(x, z), z)
  });
  const drawMinimap = () => minimap.draw(world, textures, mission.buildings, view, groundFleet.units);
  const refreshUnits = () => hud.showUnits(
    layers.aircraft.waterStatus,
    groundFleet.units,
    layers.aircraft.fleetStatus,
    groundFleet.getSummary(),
    Boolean(mission.scenario.truckWaterTank)
  );

  onSnapshot = createSnapshotHandler({
    textures, mission, layers, hud, playTone, quality, sampleHeight, drawMinimap,
    aarRecorder, captureFrame: minimap.captureFrame
  });

  const getMaxDropLength = () => mission.scenario.maxDropLength ?? Infinity;
  const tools = createTools({
    spend: mission.spend, queue: worker.queue, inspect: worker.inspect,
    spawnAircraft: layers.aircraft.spawnAircraftDrop, canDispatchAircraft: layers.aircraft.canDispatch,
    groundFleet, showToast: hud.showToast, getMaxDropLength
  });
  const strikeLightning = action => {
    worker.queue(action);
    layers.lightning.strike(action.gx, action.gz);
  };
  const storm = createStorm({
    onLightning(action) {
      strikeLightning(action);
      hud.showToast('⚡ Sucha burza! Nowe uderzenie pioruna!');
      playTone(135, 35, 0.9, 'sawtooth', 0.18);
    },
    onWindChange(direction) {
      hud.showWindShift(direction);
      baseWeather = hud.readWeather();
      hud.showWeather(baseWeather);
    }
  });
  const { keysHeld, cancelGesture } = bindMapInput(canvas, {
    scene: viewport.scene, camera: viewport.camera, getTerrain: () => layers.terrain.mesh,
    getTool: () => activeTool, useTool: tools.use, airDrop: tools.airDrop, groundOrder: tools.groundOrder,
    dropPreview: layers.dropPreview, groundPreview: layers.groundPreview, selectTool, togglePause,
    validateGroundPreview: (tool, points) => (world ? validateWorkPath(tool, points, sampleTerrain).ok : true),
    getMaxDropLength
  });

  function setPaused(value) {
    paused = value;
    hud.setPaused(value);
  }
  function togglePause() { setPaused(!paused); }
  function selectTool(tool) {
    if (tool !== activeTool) cancelGesture();
    activeTool = tool;
    hud.selectTool(tool);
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
  function setDayCycle(enabled) {
    dayCycleEnabled = Boolean(enabled);
    day = currentDay();
    hud.showDayCycle(day);
    worker.setEnvironment(day.weather);
    viewport.setDaylight(day, mission.stats.totalPowerMW);
  }
  function updateWeather() {
    baseWeather = hud.readWeather();
    hud.showWeather(baseWeather);
    day = currentDay();
    hud.showDayCycle(day);
    worker.setEnvironment(day.weather);
  }
  function focusUnit(unitId) {
    const unit = groundFleet.units.get(unitId);
    if (!unit) return;
    viewport.moveTarget(unit.x, sampleHeight(unit.x, unit.z), unit.z);
  }
  function stopOrRecallUnit(unitId) {
    const unit = groundFleet.units.get(unitId);
    if (!unit) return;
    if (unit.status === 'idle') {
      groundFleet.recallUnit(unitId);
      hud.showToast(`↩️ ${unit.label} wrócił do bazy.`);
    } else {
      groundFleet.cancelUnit(unitId);
      hud.showToast(`⏹️ Przerwano zadanie: ${unit.label}.`);
    }
    refreshUnits();
    drawMinimap();
  }
  function chooseScenario(scenarioConfig) {
    setPaused(false);
    startScenario(scenarioConfig);
  }
  function startScenario(scenarioConfig) {
    currentScenarioConfig = scenarioConfig ?? MISSIONS.sandbox;
    const scenario = mission.start(currentScenarioConfig);
    const limits = scenario.fleet ?? DEFAULT_FLEET;
    dayCycleElapsed = 0;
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
    textures.clear();

    world = generateWorldData(scenario);
    riverLanes = findRiverLanes(world);
    riverBanks = collectRiverBanks(world);
    cruiseAltitude = world.heightMap.reduce((highest, height) => Math.max(highest, height), 0) + 28;
    layers.rebuild(scenario, world, quality.effective);
    drawMinimap();
    aarRecorder.record(0, mission.stats, minimap.captureFrame);

    hud.showMission(scenario);
    baseWeather = hud.readWeather();
    day = currentDay();
    hud.showDayCycle(day);
    hud.showTelemetry(mission, quality);
    refreshUnits();
    worker.start(scenario, world, day.weather);
    viewport.setDaylight(day, mission.stats.totalPowerMW);
    viewport.centerCamera();
    hud.showToast(`Scenariusz uruchomiony: ${scenario.title}`);
  }

  hud.bind({
    selectTool, selectView, updateWeather, setDayCycle, togglePause, focusUnit, stopOrRecallUnit,
    cycleSpeed: () => (timeScale = timeScale === 4 ? 1 : timeScale * 2),
    toggleAudio: () => audio.toggle(),
    setVolume: volume => audio.setVolume(volume),
    resetMission: () => startScenario(currentScenarioConfig),
    retryMission: () => chooseScenario(currentScenarioConfig),
    chooseMission(id) {
      clearScenarioQuery();
      chooseScenario(MISSIONS[id] ?? MISSIONS.sandbox);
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
    triggerLightning() {
      strikeLightning(createLightning(24));
      hud.showToast('⚡ Uderzenie pioruna w lesie!');
      playTone(140, 38, 0.9, 'sawtooth', 0.2);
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
      mission.advance(simDt, rawDt);
      if (mission.scenario.storm && !mission.finished) storm.tick(simDt, baseWeather.windDir);
      if (dayCycleEnabled) dayCycleElapsed += simDt;
      day = currentDay();
      worker.step(Math.min(0.14, simDt * 1.35), mission.buildingCells, day.weather);
      uniforms.uTime.value += rawDt;
      groundFleet.update(simDt);
      layers.updateSimulation(simDt, textures.windData, groundFleet.units);
      audio.update(mission.stats.totalPowerMW, day.weather.windSpeed, rawDt);
      viewport.setDaylight(day, mission.stats.totalPowerMW);
      const result = mission.evaluate();
      if (result) {
        setPaused(true);
        aarRecorder.finalize(mission.elapsed, mission.stats, minimap.captureFrame);
        hud.showSummary(result, aarRecorder.summarize(), { canContinue: false });
      }
    }

    if (quality.tick(Math.min(5, frameDt))) {
      hud.showDayCycle(day);
      hud.showTelemetry(mission, quality);
      refreshUnits();
    }
    viewport.render();
  }

  startScenario(resolveInitialScenario(window.location.search));
  previousTime = performance.now();
  requestAnimationFrame(animate);
}
