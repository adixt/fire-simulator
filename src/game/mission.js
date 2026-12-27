import { GRID_N } from '../config.js';
import { worldToGrid } from '../world/coordinates.js';
import { MISSIONS } from './scenarios.js';

const INITIAL_STATS = { physicsMs: 0, activeTiles: 0, totalPowerMW: 0, burnedPct: 0, burnedHa: 0 };
const ALERT_ON_TEMPERATURE = 160;
const ALERT_OFF_TEMPERATURE = 120;
const BUILDING_DAMAGE_PER_SEC = 0.045;
const LEGACY_BUILDING_DAMAGE = 0.035;
const EARLY_WIN_MIN_ELAPSED = 15;
const EARLY_WIN_HOLD_SECONDS = 4;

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
  let sawFire = false;
  let fireActive = false;
  let extinguishedFor = 0;

  function start(idOrScenario) {
    scenario = typeof idOrScenario === 'string'
      ? (MISSIONS[idOrScenario] ?? MISSIONS.sandbox)
      : (idOrScenario ?? MISSIONS.sandbox);
    buildings = scenario.buildings.map(building => ({ ...building, hp: 100, destroyed: false, threatened: false }));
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
    sawFire = false;
    fireActive = false;
    extinguishedFor = 0;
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

    const hasActiveFire = (stats.totalPowerMW ?? 0) > 0.05
      || (stats.activeFireCells != null ? stats.activeFireCells > 0 : (stats.activeTiles ?? 0) > 0)
      || (stats.rekindleRisk != null ? stats.rekindleRisk > 0 : (stats.hotspots ?? 0) > 0);
    fireActive = hasActiveFire;
    if (hasActiveFire) {
      sawFire = true;
      extinguishedFor = 0;
    }

    const destroyedIndices = [];
    let newAlerts = 0;
    if (!snapshot.buildingTemps) return { destroyedIndices, newAlerts };

    for (const [index, building] of buildings.entries()) {
      if (building.destroyed) continue;
      const temperature = snapshot.buildingTemps[index];

      if (temperature > 260) {
        const damage = snapshot.dt != null
          ? (temperature - 240) * BUILDING_DAMAGE_PER_SEC * snapshot.dt
          : (temperature - 240) * LEGACY_BUILDING_DAMAGE;
        building.hp = Math.max(0, building.hp - damage);
      }
      if (building.hp <= 0) {
        building.destroyed = true;
        building.threatened = false;
        destroyedIndices.push(index);
        continue;
      }

      const previous = building.threatened;
      const nearby = snapshot.nearbyTemps?.[index] ?? temperature;
      building.threatened = nearby >= (previous ? ALERT_OFF_TEMPERATURE : ALERT_ON_TEMPERATURE);
      if (building.threatened && !previous) newAlerts++;
    }

    return { destroyedIndices, newAlerts };
  }

  function advance(simDt, _rawDt) {
    elapsed += simDt;
    if (scenario.duration > 0 && !finished) {
      budget += scenario.regen * simDt;
      if (sawFire && !fireActive) extinguishedFor += simDt;
    }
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
    if (!scenario.storm && sawFire && !fireActive && elapsed >= EARLY_WIN_MIN_ELAPSED && extinguishedFor >= EARLY_WIN_HOLD_SECONDS) {
      return finish(true, 'Pożar został całkowicie ugaszony przed upływem czasu!', survived);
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
    const grades = scenario.grades ?? { S: 16, A: 28, B: 42 };
    let grade = 'F';
    if (won) {
      if (burned < grades.S && survived === total) grade = 'S';
      else if (burned < grades.A) grade = 'A';
      else if (burned < grades.B) grade = 'B';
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
