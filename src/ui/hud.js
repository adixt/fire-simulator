import { TILES_N } from '../config.js';
import { formatRecordBadge } from '../game/progress.js';
import { VISIBLE_EMBER_HEAT } from '../simulation/hotspots.js';
import { T_AMB } from '../simulation/temperature.js';
import { TERRAIN_LABELS } from '../world/terrain-types.js';
import { createAarView } from './aar-view.js';
import { setupFlirLegend } from './flir-legend.js';
import { compassDirection, formatTime } from './format.js';
import { bindHudEvents } from './hud-bindings.js';

const byId = id => document.getElementById(id);
const setText = (id, value) => { byId(id).textContent = value; };

const AIR_STATUS = {
  ready: 'Gotowy', approach: 'Dolot', drop: 'Nalot', turn: 'Nawrót nad rzekę',
  descend: 'Zniżanie', scoop: 'Pobór wody', climb: 'Wznoszenie'
};
const GROUND_STATUS = {
  idle: 'Gotowy', moving: 'Dojazd', working: 'Wykonuje trasę',
  defending: 'Obrona', refilling: 'Tankowanie',
  'no-water': 'Brak drogi do wody',
  blocked: 'Ogień na trasie', 'cut-off': 'Odcięty przez ogień'
};
const HELI_STATUS = {
  ready: 'Gotowy', approach: 'Dolot', drop: 'Zrzut', 'to-water': 'Po wodę', dip: 'Nabieranie'
};

const TOOL_MIN_COSTS = { water: 120, retardant: 220, firebreak: 60, truck: 60, heli: 75 };
const CONTEXT_HINTS = {
  ignite: 'Ogień / Zaporowy: LPM lub przeciągnij, aby podpalić pas • PPM/Q/E = obrót • C = centruj',
  water: 'Canadair CL-415: kliknij lub przeciągnij pas zrzutu (maks. 85 m) • Tankuje na rzece',
  retardant: 'Phos-Chek: kliknij lub przeciągnij pas retardantu (maks. 85 m) • Przeładowanie 18 s',
  firebreak: 'Buldożer: przeciągnij trasę pasa mineralnego • Podgląd A* na żywo • Tab = kolejna jednostka',
  truck: 'Wóz gaśniczy: kliknij punkt (obrona 20 m) lub przeciągnij trasę • Tankuje przy rzece/zbiorniku',
  heli: 'Śmigłowiec Bambi: kliknij cel precyzyjnego zrzutu wody z zawisu • Nabiera wodę z rzeki/zbiornika',
  inspect: 'Inspektor fizyki: najedź lub kliknij komórkę terenu (lub pojazd) • Panel po prawej'
};

export function createHud() {
  let toastTimer;
  let toastFocus = null;
  let lastFleetSignature = '';
  const toast = byId('toast');
  const cursorHint = byId('cursor-hint');
  const windSpeed = byId('sl-wind-speed');
  const windDir = byId('sl-wind-dir');
  const humidity = byId('sl-rh');
  const rainInput = byId('sl-rain');
  const menu = byId('menu-modal');
  const summary = byId('summary-modal');
  const dropReport = byId('drop-report');
  const continueBtn = byId('btn-sum-continue');
  const fleetList = byId('fleet-list');
  const aarView = createAarView();
  setupFlirLegend(byId('flir-colors'), byId('flir-ticks'));

  function showToast(message, { focus = null } = {}) {
    toastFocus = focus;
    toast.textContent = focus ? `${message} • 📍` : message;
    toast.classList.toggle('actionable', Boolean(focus));
    if (focus) toast.title = 'Kliknij, aby przejść kamerą do zdarzenia';
    else toast.removeAttribute('title');
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
      toastFocus = null;
      toast.classList.remove('actionable');
    }, focus ? 4800 : 3200);
  }

  function consumeToastFocus() {
    if (!toastFocus) return null;
    const target = toastFocus;
    toastFocus = null;
    toast.classList.add('hidden');
    toast.classList.remove('actionable');
    clearTimeout(toastTimer);
    return target;
  }

  function showCursorHint(hint) {
    if (!hint || !hint.text) {
      cursorHint.classList.add('hidden');
      return;
    }
    cursorHint.textContent = hint.text;
    cursorHint.classList.toggle('error', Boolean(hint.isError));
    cursorHint.classList.remove('hidden');
    const pad = 12;
    const width = cursorHint.offsetWidth || 200;
    const height = cursorHint.offsetHeight || 28;
    const left = Math.max(pad, Math.min(window.innerWidth - width - pad, hint.x + 14));
    const top = Math.max(66, Math.min(window.innerHeight - height - pad, hint.y - height - 8));
    cursorHint.style.left = `${left}px`;
    cursorHint.style.top = `${top}px`;
  }

  function readWeather() {
    return {
      windSpeed: Number(windSpeed.value),
      windDir: Number(windDir.value),
      rh: Number(humidity.value),
      rain: Number(rainInput?.value ?? 0)
    };
  }

  function showWeather(weather) {
    setText('val-wind-speed', `${weather.windSpeed} km/h`);
    setText('val-wind-dir', `${weather.windDir}°`);
    setText('val-rh', `${weather.rh}%`);
    if (byId('val-rain')) setText('val-rain', `${Math.round(weather.rain ?? 0)}%`);
  }

  function showDayCycle({ time, phase, weather }) {
    setText('day-clock', time);
    setText('day-phase', phase);
    setText('current-rh', `${Math.round(weather.rh)}%`);
    setText('stat-wind', `${Math.round(weather.windSpeed)} km/h → ${compassDirection(weather.windDir)}`);
    byId('wind-compass').style.transform = `rotate(${weather.windDir}deg)`;
  }

  function showDropReport(evaporated) {
    dropReport.textContent = `Zrzut wody • odparowało do ${Math.round(evaporated * 100)}%`;
    dropReport.classList.remove('hidden');
  }

  function showWindShift(direction) {
    windDir.value = direction;
    const tag = byId('forecast-event');
    tag.textContent = 'Zmiana wiatru!';
    tag.className = 'tag-warn';
    setText('forecast-text', `Wiatr skręcił na ${direction}° — sprawdź flanki!`);
  }

  function showForecast(scenario, weather, forecast = null) {
    const tag = byId('forecast-event');
    const rain = Math.round(weather?.rain ?? 0);
    if (scenario?.storm && forecast) {
      if (forecast.nextWindDir !== null && forecast.windShiftIn <= 20) {
        tag.textContent = 'Nadchodzi zwrot';
        tag.className = 'tag-warn';
        setText('forecast-text', `Zwrot wiatru → ${forecast.nextWindDir}° za ${Math.ceil(forecast.windShiftIn)} s • piorun za ${Math.ceil(forecast.lightningIn)} s`);
      } else {
        tag.textContent = 'Sucha burza';
        tag.className = 'tag-warn';
        setText('forecast-text', `Piorun za ${Math.ceil(forecast.lightningIn)} s • zmiana wiatru za ${Math.ceil(forecast.windShiftIn)} s`);
      }
      return;
    }
    if (scenario?.windShifts && forecast) {
      if (forecast.nextWindDir !== null && forecast.windShiftIn <= 20) {
        tag.textContent = 'Nadchodzi zwrot';
        tag.className = 'tag-warn';
        setText('forecast-text', `Zwrot wiatru → ${forecast.nextWindDir}° za ${Math.ceil(forecast.windShiftIn)} s`);
      } else {
        tag.textContent = 'Zmienny wiatr';
        tag.className = 'tag-warn';
        setText('forecast-text', `Wiatr zmienny — zmiana kierunku za ${Math.ceil(forecast.windShiftIn)} s`);
      }
      return;
    }
    if (rain > 0) {
      tag.textContent = rain >= 50 ? 'Silne opady' : 'Mżawka';
      tag.className = 'tag-calm';
      setText('forecast-text', `Opady ${rain}% zwilżają ściółkę i ograniczają żagwie.`);
      return;
    }
    tag.textContent = 'Stabilnie';
    tag.className = 'tag-calm';
    setText('forecast-text', 'Brak gwałtownych zmian wiatru.');
  }

  function showMissionProgress(progressMap = {}) {
    for (const el of document.querySelectorAll('[data-record-for]')) {
      const id = el.dataset.recordFor;
      const record = progressMap?.[id];
      el.classList.remove('grade-s', 'grade-a', 'grade-b', 'grade-c');
      if (!record?.grade) {
        el.textContent = '';
        el.classList.add('hidden');
        continue;
      }
      el.textContent = formatRecordBadge(record);
      el.classList.add(`grade-${record.grade.toLowerCase()}`);
      el.classList.remove('hidden');
    }
  }

  function setDayCycleChecked(checked) {
    const toggle = byId('chk-day-cycle');
    if (toggle) toggle.checked = Boolean(checked);
  }

  function showMission(scenario) {
    windSpeed.value = scenario.windSpeed;
    windDir.value = scenario.windDir;
    humidity.value = scenario.rh;
    if (rainInput) rainInput.value = scenario.rain ?? 0;
    showWeather(readWeather());
    setText('mission-badge', scenario.badge);
    setText('mission-title', scenario.title);
    setText('mission-desc', scenario.desc);
    const tag = byId('forecast-event');
    tag.textContent = 'Stabilnie';
    tag.className = 'tag-calm';
    setText('forecast-text', 'Brak gwałtownych zmian wiatru.');
    setText('insp-tile', 'Kafel —');
    for (const field of ['tg', 'tu', 'tc', 'embers', 'm', 'f', 'w', 'terrain']) setText(`insp-${field}`, '—');
    dropReport.classList.add('hidden');
    cursorHint.classList.add('hidden');
    lastFleetSignature = '';
    fleetList.innerHTML = '';
    fleetList.classList.add('hidden');
    byId('mission-progress-wrap').classList.toggle('hidden', scenario.duration === 0);
    const isCampaign = scenario.duration > 0;
    for (const input of [windSpeed, windDir, humidity, rainInput]) {
      if (!input) continue;
      input.disabled = isCampaign;
      const row = input.closest('.control-row');
      if (row) {
        row.classList.toggle('locked', isCampaign);
        if (isCampaign) row.title = 'Pogoda zablokowana w kampanii';
        else row.removeAttribute('title');
      }
    }
    byId('sandbox-tools')?.classList.toggle('hidden', isCampaign);
    const igniteBtn = document.querySelector('.tool-btn[data-tool="ignite"]');
    if (igniteBtn) {
      const nameEl = igniteBtn.querySelector('.tool-name');
      const costEl = igniteBtn.querySelector('.tool-cost');
      if (nameEl) nameEl.textContent = isCampaign ? '🔥 Przeciwogień' : '🔥 Ogień / Zaporowy';
      if (costEl) costEl.textContent = isCampaign ? '15 pkt' : 'Darmowe';
    }
    const hasForestGoal = Boolean(scenario.minForestPct);
    byId('mission-forest-wrap').classList.toggle('hidden', !hasForestGoal);
    byId('mission-forest-bar-wrap').classList.toggle('hidden', !hasForestGoal);
    if (hasForestGoal) {
      setText('stat-forest-goal', `>${scenario.minForestPct}%`);
      setText('stat-forest', '100%');
      const forestBar = byId('mission-forest-progress');
      forestBar.style.width = '100%';
      forestBar.classList.remove('danger');
    }
    const inspectorBox = byId('inspector-box');
    if (inspectorBox) inspectorBox.open = false;
    menu.classList.add('hidden');
    hideSummary();
  }

  function showSummary(
    { won, reason, grade, survived, total, burned, burnedHa, peakPower, averageWorkerMs },
    aarSummary,
    { canContinue = false, isNewRecord = false } = {}
  ) {
    setText('sum-grade', grade);
    setText('sum-title', won === null ? 'Raport z przebiegu akcji' : won ? 'Akcja zakończona sukcesem!' : 'Obrona przełamana');
    setText('sum-desc', isNewRecord ? `${reason} 🏆 Nowy rekord!` : reason);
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
      if (scenario.minForestPct) {
        const forestPct = Math.max(0, 100 - stats.burnedPct);
        setText('stat-forest', `${forestPct.toFixed(1)}%`);
        const forestBar = byId('mission-forest-progress');
        forestBar.style.width = `${forestPct}%`;
        forestBar.classList.toggle('danger', forestPct < scenario.minForestPct + 8);
      }
    }
  }

  function showInspection(cell) {
    const inspectorBox = byId('inspector-box');
    if (inspectorBox) inspectorBox.open = true;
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

  function renderFleetList(units, showWaterTank, selectedUnitId) {
    const deployed = [...units.values()];
    if (!deployed.length) {
      if (lastFleetSignature !== '') {
        lastFleetSignature = '';
        fleetList.innerHTML = '';
        fleetList.classList.add('hidden');
      }
      return;
    }

    const signature = deployed.map(u => `${u.id}:${u.status}:${Math.round(u.water ?? 100)}:${u.prewet ? 1 : 0}:${u.queuedOrders?.length ?? 0}:${showWaterTank ? 1 : 0}:${u.id === selectedUnitId ? 1 : 0}`).join('|');
    if (signature === lastFleetSignature) return;
    lastFleetSignature = signature;

    const rows = deployed.map(unit => {
      const icon = unit.tool === 'firebreak' ? '🚜' : '🚒';
      const queuedCount = unit.queuedOrders?.length ?? 0;
      const baseStatus = GROUND_STATUS[unit.status] ?? unit.status;
      const statusText = queuedCount > 0 ? `${baseStatus} (+${queuedCount})` : baseStatus;
      const waterPct = Math.round(unit.water ?? 100);
      const waterBar = unit.tool === 'truck' && showWaterTank
        ? `<div class="fleet-water-bar"><span>💧${waterPct}%</span><div class="fleet-water-track"><div class="fleet-water-fill${waterPct < 25 ? ' low' : ''}" style="width:${waterPct}%"></div></div></div>`
        : '';
      const prewetBtn = unit.tool === 'truck'
        ? `<button type="button" class="fleet-prewet${unit.prewet ? ' active' : ''}" data-unit-prewet="1" data-unit-id="${unit.id}" title="Zraszanie prewencyjne wokół wozu (klawisz P)" aria-pressed="${unit.prewet ? 'true' : 'false'}">💦</button>`
        : '';
      const actionTitle = unit.status === 'idle' ? 'Odwołaj do bazy' : 'Przerwij zadanie';
      const actionSymbol = unit.status === 'idle' ? '✕' : '■';
      const selectedClass = unit.id === selectedUnitId ? ' selected' : '';
      return `<div class="fleet-row${selectedClass}">
        <button type="button" class="fleet-focus" data-unit-focus="1" data-unit-id="${unit.id}" title="Zaznacz i wycentruj kamerę (Esc odznacza)">
          <span class="fleet-title-line"><span>${icon} ${unit.label}</span><span class="fleet-status">${statusText}</span></span>
          ${waterBar}
        </button>
        <div class="fleet-actions">${prewetBtn}<button type="button" class="fleet-action" data-unit-action="1" data-unit-id="${unit.id}" title="${actionTitle}" aria-label="${actionTitle}: ${unit.label}">${actionSymbol}</button></div>
      </div>`;
    }).join('');

    fleetList.innerHTML = rows;
    fleetList.classList.remove('hidden');
  }

  function showUnits(waterStatus, units, aircraftFleet = null, groundSummary = null, showWaterTank = false, heliFleet = null, selectedUnitId = null) {
    if (aircraftFleet?.water?.total > 1) {
      const { ready, total, activeStage } = aircraftFleet.water;
      setText('unit-canadair', ready === total ? `${ready}/${total} gotowe` : `${ready}/${total} • ${AIR_STATUS[activeStage]}`);
    } else {
      setText('unit-canadair', AIR_STATUS[waterStatus]);
    }

    const hasRetardantLimit = Number.isFinite(aircraftFleet?.retardant?.total);
    byId('label-retardant').classList.toggle('hidden', !hasRetardantLimit);
    byId('unit-retardant').classList.toggle('hidden', !hasRetardantLimit);
    if (hasRetardantLimit) {
      const { ready, total, minReloadSec, flying } = aircraftFleet.retardant;
      if (ready === total) {
        setText('unit-retardant', total === 1 ? '1/1 gotowy' : `${ready}/${total} gotowe`);
      } else if (minReloadSec > 0) {
        setText('unit-retardant', `${ready}/${total} • ${Math.ceil(minReloadSec)}s`);
      } else {
        setText('unit-retardant', `${ready}/${total} (${flying} w locie)`);
      }
    }

    const hasHeli = (heliFleet?.total ?? 0) > 0;
    byId('label-heli').classList.toggle('hidden', !hasHeli);
    byId('unit-heli').classList.toggle('hidden', !hasHeli);
    if (hasHeli) {
      const { ready, total, activeStage } = heliFleet;
      if (ready === total) {
        setText('unit-heli', total === 1 ? '1/1 gotowy' : `${ready}/${total} gotowe`);
      } else {
        setText('unit-heli', `${ready}/${total} • ${HELI_STATUS[activeStage] ?? activeStage}`);
      }
    }

    for (const tool of ['firebreak', 'truck']) {
      const info = groundSummary?.[tool];
      if (info && info.total > 1) {
        const available = info.idle + (info.total - info.deployed);
        setText(`unit-${tool}`, `${available}/${info.total} wolne`);
      } else {
        const unit = info ? info.units[0] : [...units.values()].find(u => u.tool === tool);
        setText(`unit-${tool}`, unit ? GROUND_STATUS[unit.status] : 'Do dyspozycji');
      }
    }

    const showFleet = Boolean(showWaterTank || (groundSummary && (groundSummary.firebreak.total > 1 || groundSummary.truck.total > 1)));
    if (showFleet) {
      renderFleetList(units, showWaterTank, selectedUnitId);
    } else if (lastFleetSignature !== '') {
      lastFleetSignature = '';
      fleetList.innerHTML = '';
      fleetList.classList.add('hidden');
    }
  }

  function updateToolStates(budget, aircraftFleet = null, groundSummary = null, heliFleet = null) {
    const badges = {
      water: () => {
        if (!aircraftFleet?.water) return null;
        const { ready, total } = aircraftFleet.water;
        return { text: `${ready}/${total}`, busy: ready === 0, cooldown: false };
      },
      retardant: () => {
        if (!aircraftFleet?.retardant || !Number.isFinite(aircraftFleet.retardant.total)) return null;
        const { ready, total, minReloadSec } = aircraftFleet.retardant;
        const cooling = ready === 0 && minReloadSec > 0;
        return {
          text: cooling ? `⏳ ${Math.ceil(minReloadSec)}s` : `${ready}/${total}`,
          busy: ready === 0 && !cooling,
          cooldown: cooling
        };
      },
      heli: () => {
        if (!heliFleet) return null;
        const { ready, total } = heliFleet;
        return { text: total > 0 ? `${ready}/${total}` : '—', busy: ready === 0, cooldown: false };
      },
      firebreak: () => {
        const info = groundSummary?.firebreak;
        if (!info) return null;
        const available = info.idle + (info.total - info.deployed);
        return { text: `${available}/${info.total}`, busy: available === 0, cooldown: false };
      },
      truck: () => {
        const info = groundSummary?.truck;
        if (!info) return null;
        const available = info.idle + (info.total - info.deployed);
        return { text: `${available}/${info.total}`, busy: available === 0, cooldown: false };
      }
    };

    for (const [tool, compute] of Object.entries(badges)) {
      const btn = document.querySelector(`.tool-btn[data-tool="${tool}"]`);
      if (!btn) continue;
      const state = compute();
      const badge = btn.querySelector(`[data-badge="${tool}"]`);
      if (badge) {
        badge.textContent = state?.text ?? '';
        badge.classList.toggle('busy', Boolean(state?.busy));
        badge.classList.toggle('cooldown', Boolean(state?.cooldown));
      }
      const minCost = TOOL_MIN_COSTS[tool] ?? 0;
      btn.classList.toggle('unaffordable', Number.isFinite(budget) && budget < minCost);
      btn.classList.toggle('unavailable', Boolean(state?.busy || state?.cooldown));
    }
  }

  function showContextBar(tool, selectedUnit = null) {
    const bar = byId('context-bar');
    if (!bar) return;
    if (selectedUnit) {
      const status = GROUND_STATUS[selectedUnit.status] ?? selectedUnit.status;
      const prewetHint = selectedUnit.tool === 'truck' ? ' • P = zraszanie' : '';
      bar.textContent = `Zaznaczono: ${selectedUnit.label} (${status}) • Przeciągnij = przekieruj • Alt/Ctrl+przeciągnij = kolejka${prewetHint} • Tab = następna • Esc = odznacz`;
      return;
    }
    bar.textContent = CONTEXT_HINTS[tool] ?? '';
  }

  return {
    bind: handlers => bindHudEvents({
      weatherInputs: [windSpeed, windDir, humidity, rainInput].filter(Boolean),
      menu,
      continueBtn,
      handlers,
      setText,
      hideSummary,
      stopAar: () => aarView.stop()
    }),
    showToast, consumeToastFocus, showCursorHint, readWeather, showWeather, showDayCycle, showDropReport,
    showMission, showMissionProgress, setDayCycleChecked, showSummary, hideSummary, showTelemetry, showInspection, showWindShift, showForecast, showUnits,
    updateToolStates, showContextBar,
    setPaused(paused) {
      setText('btn-pause', paused ? '▶' : '⏸');
      byId('pause-banner')?.classList.toggle('hidden', !paused);
    },
    selectTool(tool) {
      document.querySelectorAll('.tool-btn').forEach(button => button.classList.toggle('active', button.dataset.tool === tool));
      if (tool === 'inspect') {
        const inspectorBox = byId('inspector-box');
        if (inspectorBox) inspectorBox.open = true;
      }
    },
    selectView(view) {
      document.querySelectorAll('.view-btn').forEach(button => button.classList.toggle('active', button.dataset.view === view));
      byId('flir-legend').classList.toggle('hidden', view !== 'flir');
    }
  };
}
