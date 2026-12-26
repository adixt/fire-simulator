import { nearestRiverLane } from '../world/river-lanes.js';
import { createAircraft } from './aircraft.js';
import { createBridges } from './bridges.js';
import { createBuildings } from './buildings.js';
import { createDropPreview } from './drop-preview.js';
import { createFlames } from './flames.js';
import { createForest } from './forest.js';
import { createGroundPreview } from './ground-preview.js';
import { createGroundVehicles } from './ground-vehicles.js';
import { createLightningEffect } from './lightning.js';
import { createParticles } from './particles.js';
import { createTerrain } from './terrain.js';
import { createWindArrows } from './wind-arrows.js';

export function createSceneLayers({
  scene, uniforms, queueAction, sampleHeight, playTone, getRiverLanes, getCruiseAltitude,
  getBridges = () => []
}) {
  const terrain = createTerrain(scene, uniforms);
  const bridges = createBridges(scene);
  const dropPreview = createDropPreview(scene, sampleHeight);
  const groundPreview = createGroundPreview(scene, sampleHeight);
  const groundVehicles = createGroundVehicles(scene, sampleHeight, getBridges);
  const lightning = createLightningEffect(scene, sampleHeight);
  const forest = createForest(scene, uniforms, queueAction);
  const buildings = createBuildings(scene);
  const flames = createFlames(scene, uniforms);
  const particles = createParticles(scene, queueAction);
  const windArrows = createWindArrows(scene);
  const aircraft = createAircraft(scene, {
    queueAction,
    sampleHeightWorld: sampleHeight,
    playTone,
    findLane: point => nearestRiverLane(getRiverLanes(), point),
    cruiseHeight: getCruiseAltitude,
    onScooping: point => {
      for (const offset of [-1.6, 0, 1.6]) {
        particles.spawnSmoke(point.x + offset, point.y - 1.1, point.z, 2.2, true);
      }
    },
    onDropRelease: (pos, dir, type) => {
      particles.spawnDropCurtain(pos.x, pos.y, pos.z, dir.x, dir.z, type);
    }
  });

  function clear() {
    aircraft.clear();
    groundVehicles.clear();
    bridges.clear();
    lightning.clear();
    particles.clear();
    flames.mesh.count = 0;
  }

  function rebuild(scenario, world, effectiveQuality) {
    terrain.build(world, sampleHeight);
    bridges.build(world.bridges, sampleHeight);
    forest.build(scenario, world, sampleHeight, effectiveQuality);
    buildings.build(scenario.buildings, sampleHeight);
  }

  function updateAmbient(rawDt, buildingStates, now) {
    buildings.updateAlerts(buildingStates, now);
    lightning.update(rawDt);
  }

  function updateSimulation(simDt, windData, groundUnits) {
    particles.update(simDt, flames.mesh, windData, sampleHeight);
    forest.update(simDt);
    windArrows.update(windData, sampleHeight);
    aircraft.update(simDt);
    groundVehicles.update(groundUnits);
  }

  function setViewMode(mode) {
    windArrows.setVisible(mode === 'wind');
    particles.setSmokeVisible(mode !== 'flir');
  }

  return {
    terrain, bridges, dropPreview, groundPreview, groundVehicles, lightning,
    forest, buildings, flames, particles, windArrows, aircraft,
    clear, rebuild, updateAmbient, updateSimulation, setViewMode,
    setQuality: level => forest.setQuality(level)
  };
}
