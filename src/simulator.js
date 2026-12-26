import { GRID_N } from './config.js';
import { AudioEngine } from './audio/engine.js';
import { createAarRecorder } from './game/aar-recorder.js';
import { sampleDayCycle } from './game/day-cycle.js';
import { createGroundFleet } from './game/ground-fleet.js';
import { createMission } from './game/mission.js';
import { applyScenarioOverrides, buildScenarioUrl, parseScenarioParams } from './game/scenario-url.js';
import { MISSIONS } from './game/scenarios.js';
import { createLightning, createStorm } from './game/storm.js';
import { createTools } from './game/tools.js';
import { createAircraft } from './render/aircraft.js';
import { createBuildings } from './render/buildings.js';
import { createDropPreview } from './render/drop-preview.js';
import { createFlames } from './render/flames.js';
import { createForest } from './render/forest.js';
import { createGroundPreview } from './render/ground-preview.js';
import { createGroundVehicles } from './render/ground-vehicles.js';
import { createLightningEffect } from './render/lightning.js';
import { createParticles } from './render/particles.js';
import { createQualityController } from './render/quality.js';
import { createSimulationTextures } from './render/simulation-textures.js';
import { createTerrain } from './render/terrain.js';
import { createViewport } from './render/viewport.js';
import { createWindArrows } from './render/wind-arrows.js';
import { createWorkerClient } from './simulation/worker-client.js';
import { T_AMB, SURFACE_TEMPERATURE_SPAN, CROWN_TEMPERATURE_SPAN } from './simulation/temperature.js';
import { bindDemDrop } from './ui/dem-drop.js';
import { createHud } from './ui/hud.js';
import { bindMapInput } from './ui/map-input.js';
import { createMinimap } from './ui/minimap.js';
import { sampleHeightWorld, worldToGrid } from './world/coordinates.js';
import { generateWorldData } from './world/generate.js';
import { createDemScenario } from './world/heightmap-import.js';
import { findRiverLanes, nearestRiverLane } from './world/river-lanes.js';
import { RIVER, ROAD } from './world/terrain-types.js';

const VIEW_MODES = { normal: 0, flir: 1, wind: 2, tiles: 3 };

export function startSimulator(canvas, minimapCanvas) {
  let world;
  let activeTool = 'ignite';
  let view = 'normal';
  let paused = false;
  let timeScale = 1;
  let previousTime;
  let baseWeather;
  let day;
  let riverLanes;
  let cruiseAltitude;
  let currentScenarioConfig = MISSIONS.sandbox;
  let resumeAfterAar = false;

  const mission = createMission();
  const aarRecorder = createAarRecorder();
  const hud = createHud();
  const audio = new AudioEngine();
  const playTone = audio.playTone.bind(audio);
  const worker = createWorkerClient({
    onSnapshot,
    onInspect: hud.showInspection,
    onError: () => hud.showToast('Nie udało się uruchomić fizyki symulacji.')
  });
  const textures = createSimulationTextures(worker.initialBuffers);
  const { uniforms } = textures;
  const viewport = createViewport(canvas, uniforms);
  const { scene, camera } = viewport;
  const sampleHeight = (x, z) => sampleHeightWorld(world, x, z);
  const terrain = createTerrain(scene, uniforms);
  const dropPreview = createDropPreview(scene, sampleHeight);
  const groundPreview = createGroundPreview(scene, sampleHeight);
  const groundVehicles = createGroundVehicles(scene, sampleHeight);
  const lightning = createLightningEffect(scene, sampleHeight);
  const forest = createForest(scene, uniforms, worker.queue);
  const quality = createQualityController(level => {
    viewport.setQuality(level);
    forest.setQuality(level);
  });
  const buildings = createBuildings(scene);
  const flames = createFlames(scene, uniforms);
  const particles = createParticles(scene, worker.queue);
  const groundFleet = createGroundFleet({
    sampleGround, queueAction: worker.queue,
    onWork: unit => {
      if (unit.tool === 'truck') particles.spawnSmoke(unit.x, sampleHeight(unit.x, unit.z) + 1.5, unit.z, 3.2, true);
    }
  });
  const windArrows = createWindArrows(scene);
  const aircraft = createAircraft(scene, {
    queueAction: worker.queue, sampleHeightWorld: sampleHeight, playTone,
    findLane: point => nearestRiverLane(riverLanes, point),
    cruiseHeight: () => cruiseAltitude,
    onScooping: point => {
      for (const offset of [-1.6, 0, 1.6]) particles.spawnSmoke(point.x + offset, point.y - 1.1, point.z, 2.2, true);
    }
  });
  const minimap = createMinimap(minimapCanvas, {
    onNavigate: (x, z) => viewport.moveTarget(x, sampleHeight(x, z), z)
  });
  const tools = createTools({
    spend: mission.spend, queue: worker.queue, inspect: worker.inspect,
    spawnAircraft: aircraft.spawnAircraftDrop, canDispatchAircraft: aircraft.canDispatch,
    groundFleet, showToast: hud.showToast
  });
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
    scene, camera, getTerrain: () => terrain.mesh, getTool: () => activeTool,
    useTool: tools.use, airDrop: tools.airDrop, groundOrder: tools.groundOrder,
    dropPreview, groundPreview, selectTool, togglePause
  });

  hud.bind({
    selectTool, selectView, updateWeather, togglePause,
    cycleSpeed() {
      timeScale = timeScale === 4 ? 1 : timeScale * 2;
      return timeScale;
    },
    toggleAudio: () => audio.toggle(),
    setVolume: volume => audio.setVolume(volume),
    resetMission: () => startScenario(currentScenarioConfig),
    retryMission: () => chooseScenario(currentScenarioConfig),
    chooseMission,
    openAar() {
      resumeAfterAar = !paused && !mission.finished;
      setPaused(true);
      aarRecorder.finalize(mission.elapsed, mission.stats, minimap.captureFrame);
      const survived = mission.buildings.filter(b => !b.destroyed).length;
      const total = mission.buildings.length;
      const burned = mission.stats.burnedPct;
      hud.showSummary({
        won: null,
        grade: mission.scenario.duration ? '…' : '★',
        reason: 'Podgląd przebiegu pożaru i tempa rozprzestrzeniania.',
        survived,
        total,
        burned,
        burnedHa: mission.stats.burnedHa,
        peakPower: mission.stats.totalPowerMW,
        averageWorkerMs: mission.stats.physicsMs
      }, aarRecorder.summarize(), { canContinue: !mission.finished });
    },
    continueMission() {
      if (resumeAfterAar) setPaused(false);
      resumeAfterAar = false;
    },
    shareScenario() {
      const url = buildScenarioUrl(window.location.href, mission.scenario, baseWeather);
      try {
        window.history.replaceState(null, '', url);
      } catch { /* ignore history restrictions */ }
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(
          () => hud.showToast('🔗 Link do scenariusza skopiowany do schowka!'),
          () => hud.showToast('🔗 Zaktualizowano link scenariusza w pasku adresu.')
        );
      } else {
        hud.showToast('🔗 Zaktualizowano link scenariusza w pasku adresu.');
      }
    },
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
    onImport(dem) {
      const scenario = createDemScenario(MISSIONS.sandbox, dem);
      chooseScenario(scenario);
    },
    onError: hud.showToast
  });

  function drawMinimap() {
    minimap.draw(world, textures, mission.buildings, view, groundFleet.units);
  }

  function sampleGround(x, z) {
    const { gx, gz } = worldToGrid(x, z);
    const cell = gz * GRID_N + gx;
    const offset = cell * 4;
    const surface = textures.stateData[offset] * SURFACE_TEMPERATURE_SPAN;
    const crown = textures.crownData[offset] * CROWN_TEMPERATURE_SPAN;
    return {
      terrain: world.riverMask[cell] ? RIVER : world.roadMask[cell] ? ROAD : world.terrainMask[cell],
      slope: Math.hypot(world.slopeX[cell], world.slopeZ[cell]),
      heat: T_AMB + Math.max(surface, crown) / 255
    };
  }

  function strikeLightning(action) {
    worker.queue(action);
    lightning.strike(action.gx, action.gz);
  }

  function onSnapshot(snapshot) {
    textures.upload(snapshot);
    for (const event of snapshot.stats.spottingEvents) particles.spawnSpottingEmber(event, sampleHeight);
    for (const event of snapshot.stats.fallingEvents) forest.triggerTreeFall(event);
    if (snapshot.stats.steamEvents.length) {
      let mostEvaporated = 0;
      for (const event of snapshot.stats.steamEvents) {
        particles.spawnAirDropSteam(event, sampleHeight);
        mostEvaporated = Math.max(mostEvaporated, event.fraction);
      }
      hud.showDropReport(mostEvaporated);
    }
    const { destroyedIndices, newAlerts } = mission.recordSnapshot(snapshot);
    for (const index of destroyedIndices) buildings.markDestroyed(index);
    if (destroyedIndices.length) {
      hud.showToast('⚠️ Obiekt spłonął! Wzmocnij obronę!');
      playTone(420, 160, 0.45, 'sawtooth', 0.14);
    } else if (newAlerts) {
      hud.showToast(newAlerts === 1 ? '⚠️ Ogień zbliża się do obiektu!' : '⚠️ Ogień zbliża się do kilku obiektów!');
      playTone(650, 435, 0.32, 'triangle', 0.12);
    }
    flames.update(textures, sampleHeight, quality.effective);
    drawMinimap();
    aarRecorder.record(mission.elapsed, mission.stats, minimap.captureFrame);
  }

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
    windArrows.setVisible(mode === 'wind');
    particles.setSmokeVisible(mode !== 'flir');
    hud.selectView(mode);
    drawMinimap();
  }

  function setPaused(value) {
    paused = value;
    hud.setPaused(value);
  }

  function togglePause() {
    setPaused(!paused);
  }

  function updateWeather() {
    baseWeather = hud.readWeather();
    hud.showWeather(baseWeather);
    day = sampleDayCycle(mission.elapsed, baseWeather, mission.scenario.startHour);
    hud.showDayCycle(day);
    worker.setEnvironment(day.weather);
  }

  function chooseScenario(scenarioConfig) {
    setPaused(false);
    startScenario(scenarioConfig);
  }

  function chooseMission(id) {
    const base = MISSIONS[id] ?? MISSIONS.sandbox;
    try {
      const url = new URL(window.location.href);
      if (url.search) {
        url.search = '';
        window.history.replaceState(null, '', url.toString());
      }
    } catch { /* ignore history restrictions */ }
    chooseScenario(base);
  }

  function startScenario(scenarioConfig) {
    currentScenarioConfig = scenarioConfig ?? MISSIONS.sandbox;
    const scenario = mission.start(currentScenarioConfig);
    resumeAfterAar = false;
    aarRecorder.reset();
    cancelGesture();
    storm.reset();
    aircraft.clear();
    groundFleet.clear();
    groundVehicles.clear();
    lightning.clear();
    particles.clear();
    textures.clear();
    flames.mesh.count = 0;

    world = generateWorldData(scenario);
    riverLanes = findRiverLanes(world);
    cruiseAltitude = world.heightMap.reduce((highest, height) => Math.max(highest, height), 0) + 28;
    terrain.build(world, sampleHeight);
    forest.build(scenario, world, sampleHeight, quality.effective);
    buildings.build(scenario.buildings, sampleHeight);
    drawMinimap();
    aarRecorder.record(0, mission.stats, minimap.captureFrame);

    hud.showMission(scenario);
    baseWeather = hud.readWeather();
    day = sampleDayCycle(0, baseWeather, scenario.startHour);
    hud.showDayCycle(day);
    hud.showTelemetry(mission, quality);
    hud.showUnits(aircraft.waterStatus, groundFleet.units);
    worker.start(scenario, world, day.weather);
    viewport.setDaylight(day, mission.stats.totalPowerMW);
    viewport.centerCamera();
    hud.showToast(`Scenariusz uruchomiony: ${scenario.title}`);
  }

  function animate(now) {
    requestAnimationFrame(animate);
    const frameDt = Math.max(0, (now - previousTime) * 0.001);
    const rawDt = Math.min(0.05, frameDt);
    previousTime = now;
    viewport.updateCamera(rawDt, keysHeld);
    buildings.updateAlerts(mission.buildings, now);
    lightning.update(rawDt);

    if (!paused) {
      const simDt = rawDt * timeScale;
      mission.advance(simDt, rawDt);
      if (mission.scenario.storm && !mission.finished) storm.tick(simDt, baseWeather.windDir);
      day = sampleDayCycle(mission.elapsed, baseWeather, mission.scenario.startHour);
      worker.step(Math.min(0.14, simDt * 1.35), mission.buildingCells, day.weather);
      uniforms.uTime.value += rawDt;
      particles.update(simDt, flames.mesh, textures.windData, sampleHeight);
      forest.update(simDt);
      windArrows.update(textures.windData, sampleHeight);
      aircraft.update(simDt);
      groundFleet.update(simDt);
      groundVehicles.update(groundFleet.units);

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
      hud.showUnits(aircraft.waterStatus, groundFleet.units);
    }
    viewport.render();
  }

  const initialParams = parseScenarioParams(window.location.search);
  const initialScenario = initialParams.hasParams
    ? applyScenarioOverrides(MISSIONS[initialParams.id], initialParams.overrides)
    : MISSIONS.sandbox;
  startScenario(initialScenario);
  previousTime = performance.now();
  requestAnimationFrame(animate);
}
