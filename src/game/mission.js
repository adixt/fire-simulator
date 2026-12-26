import { GRID_N } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { MISSIONS } from './scenarios.js';

const INITIAL_STATS = { physicsMs: 0, activeTiles: 0, totalPowerMW: 0, burnedPct: 0, burnedHa: 0 };

export function createMission() {
  let scenario = MISSIONS.sandbox;
  let buildings = [];
  let buildingCells = [];
  let elapsed = 0;
  let budget = Infinity;
  let finished = false;
  let stats = INITIAL_STATS;
  let peakPower = 0;
  let averageWorkerMs = 0;

  function start(id) {
    scenario = MISSIONS[id] ?? MISSIONS.sandbox;
    buildings = scenario.buildings.map(({ x, z }) => ({ x, z, hp: 100, destroyed: false }));
    buildingCells = buildings.map(({ x, z }) => {
      const { gx, gz } = worldToGrid(x, z);
      return gz * GRID_N + gx;
    });
    elapsed = 0;
    budget = scenario.budget;
    finished = false;
    stats = INITIAL_STATS;
    peakPower = 0;
    averageWorkerMs = 0;
    return scenario;
  }

  function spend(cost) {
    if (budget < cost) return false;
    budget -= cost;
    return true;
  }

  function recordSnapshot(snapshot) {
    stats = snapshot.stats;
    peakPower = Math.max(peakPower, stats.totalPowerMW);
    averageWorkerMs = averageWorkerMs === 0 ? stats.physicsMs : averageWorkerMs * 0.9 + stats.physicsMs * 0.1;

    const destroyedIndices = [];
    if (!snapshot.buildingTemps) return destroyedIndices;

    for (const [index, building] of buildings.entries()) {
      const temperature = snapshot.buildingTemps[index];
      if (building.destroyed || temperature <= 260) continue;

      building.hp -= (temperature - 240) * 0.035;
      if (building.hp <= 0) {
        building.destroyed = true;
        destroyedIndices.push(index);
      }
    }

    return destroyedIndices;
  }

  function advance(simDt, rawDt) {
    elapsed += simDt;
    if (scenario.duration > 0 && !finished) budget += scenario.regen * rawDt;
  }

  function evaluate() {
    if (!scenario.duration || finished) return null;

    const survived = buildings.filter(building => !building.destroyed).length;
    if (scenario.minBuildings && survived < scenario.minBuildings) {
      return finish(false, `Zniszczono zbyt wiele obiektów (ocalało ${survived}/${buildings.length}).`, survived);
    }
    if (scenario.minForestPct && 100 - stats.burnedPct < scenario.minForestPct) {
      return finish(false, `Spłonęło ponad ${100 - scenario.minForestPct}% rezerwatu.`, survived);
    }
    if (elapsed >= scenario.duration) {
      return finish(true, 'Utrzymano linie obrony do opanowania żywiołu!', survived);
    }
    return null;
  }

  function finish(won, reason, survived) {
    finished = true;
    const total = buildings.length;
    const burned = stats.burnedPct;
    let grade = 'F';
    if (won) {
      if (burned < 16 && survived === total) grade = 'S';
      else if (burned < 28) grade = 'A';
      else if (burned < 42) grade = 'B';
      else grade = 'C';
    }
    return { won, reason, grade, survived, total, burned, burnedHa: stats.burnedHa, peakPower, averageWorkerMs };
  }

  return {
    start, spend, recordSnapshot, advance, evaluate,
    get scenario() { return scenario; },
    get buildings() { return buildings; },
    get buildingCells() { return buildingCells; },
    get elapsed() { return elapsed; },
    get budget() { return budget; },
    get finished() { return finished; },
    get stats() { return stats; }
  };
}
