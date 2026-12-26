import { TILES_N } from '../config.js';
import { FLIR_MAX, FLIR_STOPS, flirPosition } from '../render/flir-palette.js';
import { VISIBLE_EMBER_HEAT } from '../simulation/hotspots.js';
import { T_AMB } from '../simulation/temperature.js';
import { TERRAIN_LABELS } from '../world/terrain-types.js';
import { createAarView } from './aar-view.js';

const byId = id => document.getElementById(id);
const setText = (id, value) => { byId(id).textContent = value; };
const AIR_STATUS = {
  ready: 'Gotowy', approach: 'Dolot', drop: 'Nalot', turn: 'Nawrót nad rzekę',
  descend: 'Zniżanie', scoop: 'Pobór wody', climb: 'Wznoszenie'
};
const GROUND_STATUS = {
  idle: 'Gotowy', moving: 'Dojazd', working: 'Wykonuje trasę',
  blocked: 'Ogień na trasie', 'cut-off': 'Odcięty przez ogień'
};

function setupFlirLegend() {
  const stops = FLIR_STOPS.map(({ color, temperature }) => `${color} ${flirPosition(temperature)}%`).join(', ');
  const bar = byId('flir-colors');
  bar.style.backgroundImage = `linear-gradient(to right, ${stops})`;
  const linear = `linear-gradient(to right in srgb-linear, ${stops})`;
  if (CSS.supports('background-image', linear)) bar.style.backgroundImage = linear;

  const ticks = FLIR_STOPS.map(({ temperature }) => {
    const label = document.createElement('span');
    label.style.left = `${flirPosition(temperature)}%`;
    label.textContent = temperature === FLIR_MAX ? `≥${temperature}` : String(temperature);
    return label;
  });
  byId('flir-ticks').replaceChildren(...ticks);
}

function formatTime(seconds) {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  const remainder = String(Math.floor(seconds % 60)).padStart(2, '0');
  return `${minutes}:${remainder}`;
}

export function createHud() {
  let toastTimer;
  const toast = byId('toast');
  const windSpeed = byId('sl-wind-speed');
  const windDir = byId('sl-wind-dir');
  const humidity = byId('sl-rh');
  const menu = byId('menu-modal');
  const summary = byId('summary-modal');
  const dropReport = byId('drop-report');
  const continueBtn = byId('btn-sum-continue');
  const aarView = createAarView();
  setupFlirLegend();

  function showToast(message) {
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
  }

  function readWeather() {
    return { windSpeed: Number(windSpeed.value), windDir: Number(windDir.value), rh: Number(humidity.value) };
  }

  function showWeather({ windSpeed, windDir, rh }) {
    setText('val-wind-speed', `${windSpeed} km/h`);
    setText('val-wind-dir', `${windDir}°`);
    setText('val-rh', `${rh}%`);
  }

  function showDayCycle({ time, phase, weather: { windSpeed, windDir, rh } }) {
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    setText('day-clock', time);
    setText('day-phase', phase);
    setText('current-rh', `${Math.round(rh)}%`);
    setText('stat-wind', `${Math.round(windSpeed)} km/h → ${directions[Math.round(windDir / 45) % 8]}`);
    byId('wind-compass').style.transform = `rotate(${windDir}deg)`;
  }

  function showDropReport(evaporated) {
    dropReport.textContent = `Zrzut wody • odparowało do ${Math.round(evaporated * 100)}%`;
    dropReport.classList.remove('hidden');
  }

  function showWindShift(direction) {
    windDir.value = direction;
    setText('forecast-event', 'Zmiana wiatru!');
    setText('forecast-text', `Wiatr skręcił na ${direction}° — sprawdź flanki!`);
  }

  function showMission(scenario) {
    windSpeed.value = scenario.windSpeed;
    windDir.value = scenario.windDir;
    humidity.value = scenario.rh;
    showWeather(readWeather());
    setText('mission-badge', scenario.badge);
    setText('mission-title', scenario.title);
    setText('mission-desc', scenario.desc);
    setText('forecast-event', 'Stabilnie');
    setText('forecast-text', 'Brak gwałtownych zmian wiatru.');
    setText('insp-tile', 'Kafel —');
    for (const field of ['tg', 'tu', 'tc', 'embers', 'm', 'f', 'w', 'terrain']) setText(`insp-${field}`, '—');
    dropReport.classList.add('hidden');
    byId('mission-progress-wrap').classList.toggle('hidden', scenario.duration === 0);
    menu.classList.add('hidden');
    summary.classList.add('hidden');
    aarView.stop();
  }

  function showSummary(
    { won, reason, grade, survived, total, burned, burnedHa, peakPower, averageWorkerMs },
    aarSummary,
    { canContinue = false } = {}
  ) {
    setText('sum-grade', grade);
    setText('sum-title', won === null ? 'Raport z przebiegu akcji' : won ? 'Akcja zakończona sukcesem!' : 'Obrona przełamana');
    setText('sum-desc', reason);
    setText('sum-burned', `${burned.toFixed(1)}% (${burnedHa.toFixed(1)} ha)`);
    setText('sum-buildings', total ? `${survived} / ${total}` : '—');
    setText('sum-peak', `${Math.max(peakPower, aarSummary?.peakPowerMW ?? 0).toFixed(1)} MW`);
    setText('sum-spread', `${(aarSummary?.peakSpreadRateHaMin ?? 0).toFixed(1)} ha/min`);
    setText('sum-worker', `${averageWorkerMs.toFixed(2)} ms`);
    continueBtn.classList.toggle('hidden', !canContinue);
    summary.classList.remove('hidden');
    aarView.show(aarSummary);
  }

  function hideSummary() {
    summary.classList.add('hidden');
    aarView.stop();
  }

  function showTelemetry(mission, quality) {
    const { elapsed, stats, budget, buildings, scenario } = mission;
    setText('stat-time', formatTime(elapsed));
    setText('stat-power', `${stats.totalPowerMW.toFixed(1)} MW`);
    setText('stat-burned', `${stats.burnedHa.toFixed(1)} ha (${stats.burnedPct.toFixed(1)}%)`);
    setText('stat-worker', `${stats.physicsMs.toFixed(1)} ms`);
    setText('stat-tiles', `${stats.activeTiles} / ${TILES_N * TILES_N}`);
    setText('stat-fps', `${quality.fps} • ${quality.effective.toUpperCase()}`);
    setText('stat-hotspots', String(stats.hotspots ?? 0));
    setText('mission-budget', budget === Infinity ? '∞ pkt' : `${Math.floor(budget)} pkt`);

    if (scenario.duration) {
      const survivors = buildings.filter(building => !building.destroyed).length;
      setText('stat-buildings', `${survivors}/${buildings.length}`);
      setText('stat-remaining', formatTime(Math.max(0, scenario.duration - elapsed)));
      byId('mission-progress').style.width = `${Math.min(100, elapsed / scenario.duration * 100)}%`;
    }
  }

  function showInspection(cell) {
    setText('insp-tile', `Kafel [${cell.tx},${cell.tz}] • ${cell.active ? 'AKTYWNY' : 'ŚPI'}`);
    setText('insp-tg', `${cell.tg.toFixed(0)}°C`);
    setText('insp-tu', `${cell.tu.toFixed(0)}°C`);
    setText('insp-tc', `${cell.tc.toFixed(0)}°C`);
    setText('insp-embers', cell.emberHeat >= VISIBLE_EMBER_HEAT ? `${Math.round(T_AMB + cell.emberHeat)}°C` : '—');
    setText('insp-m', `${(cell.mg * 100).toFixed(0)}%`);
    setText('insp-f', `${(cell.fg * 100).toFixed(0)}% / ${(cell.fc * 100).toFixed(0)}%`);
    setText('insp-w', `${(Math.hypot(cell.vx, cell.vz) * 3.6).toFixed(0)} km/h ↑${cell.wz.toFixed(1)}`);
    setText('insp-terrain', TERRAIN_LABELS[cell.terrain]);
  }

  function showUnits(waterStatus, units) {
    setText('unit-canadair', AIR_STATUS[waterStatus]);
    for (const tool of ['firebreak', 'truck']) {
      const unit = units.get(tool);
      setText(`unit-${tool}`, unit ? GROUND_STATUS[unit.status] : 'Do dyspozycji');
    }
  }

  function bind(handlers) {
    document.querySelectorAll('.tool-btn').forEach(button => button.addEventListener('click', () => handlers.selectTool(button.dataset.tool)));
    document.querySelectorAll('.view-btn').forEach(button => button.addEventListener('click', () => handlers.selectView(button.dataset.view)));
    for (const slider of [windSpeed, windDir, humidity]) slider.addEventListener('input', handlers.updateWeather);

    byId('btn-pause').addEventListener('click', handlers.togglePause);
    byId('btn-speed').addEventListener('click', event => { event.currentTarget.textContent = `${handlers.cycleSpeed()}x`; });
    byId('btn-audio').addEventListener('click', event => {
      const enabled = handlers.toggleAudio();
      event.currentTarget.textContent = enabled ? '🔊' : '🔇';
      event.currentTarget.setAttribute('aria-pressed', String(enabled));
    });
    byId('sl-volume').addEventListener('input', event => {
      const volume = Number(event.currentTarget.value);
      setText('val-volume', `${volume}%`);
      handlers.setVolume(volume / 100);
    });
    byId('btn-reset').addEventListener('click', handlers.resetMission);
    byId('btn-aar').addEventListener('click', handlers.openAar);
    byId('btn-share').addEventListener('click', handlers.shareScenario);
    byId('btn-import-dem').addEventListener('click', () => byId('input-dem').click());
    byId('btn-menu').addEventListener('click', () => menu.classList.remove('hidden'));
    byId('btn-close-menu').addEventListener('click', () => menu.classList.add('hidden'));
    continueBtn.addEventListener('click', () => {
      hideSummary();
      handlers.continueMission();
    });
    byId('btn-sum-retry').addEventListener('click', () => {
      aarView.stop();
      handlers.retryMission();
    });
    byId('btn-sum-menu').addEventListener('click', () => {
      hideSummary();
      menu.classList.remove('hidden');
    });
    for (const card of document.querySelectorAll('.mission-card')) {
      card.addEventListener('click', () => handlers.chooseMission(card.dataset.mission));
    }
    byId('btn-lightning').addEventListener('click', handlers.triggerLightning);
    byId('sel-quality').addEventListener('change', event => handlers.selectQuality(event.currentTarget.value));
  }

  return {
    bind, showToast, readWeather, showWeather, showDayCycle, showDropReport,
    showMission, showSummary, hideSummary, showTelemetry, showInspection, showWindShift, showUnits,
    setPaused: paused => setText('btn-pause', paused ? '▶' : '⏸'),
    selectTool: tool => document.querySelectorAll('.tool-btn').forEach(button => button.classList.toggle('active', button.dataset.tool === tool)),
    selectView(view) {
      document.querySelectorAll('.view-btn').forEach(button => button.classList.toggle('active', button.dataset.view === view));
      byId('flir-legend').classList.toggle('hidden', view !== 'flir');
    }
  };
}
