import { createEmberParticles } from './ember-particles.js';
import { createSmokeParticles } from './smoke-particles.js';

export function createParticles(scene, queueAction) {
  const smoke = createSmokeParticles(scene);
  const embers = createEmberParticles(scene, queueAction);

  return {
    spawnSmoke: smoke.spawnSmoke,
    spawnAirDropSteam: smoke.spawnAirDropSteam,
    spawnDropCurtain: smoke.spawnDropCurtain,
    spawnWaterSplash: smoke.spawnWaterSplash,
    spawnDirtDust: smoke.spawnDirtDust,
    spawnSpottingEmber: embers.spawnSpottingEmber,
    update(dt, flameMesh, windData, sampleHeightWorld) {
      smoke.update(dt, flameMesh, windData);
      embers.update(dt, sampleHeightWorld);
    },
    clear() {
      smoke.clear();
      embers.clear();
    },
    setSmokeVisible: smoke.setVisible
  };
}
