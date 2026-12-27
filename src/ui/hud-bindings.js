const byId = id => document.getElementById(id);

export function bindHudEvents({ weatherInputs, menu, continueBtn, handlers, setText, hideSummary, stopAar }) {
  document.querySelectorAll('.tool-btn').forEach(button => {
    button.addEventListener('click', () => handlers.selectTool(button.dataset.tool));
  });
  document.querySelectorAll('.view-btn').forEach(button => {
    button.addEventListener('click', () => handlers.selectView(button.dataset.view));
  });
  for (const slider of weatherInputs) slider.addEventListener('input', handlers.updateWeather);

  byId('btn-pause').addEventListener('click', handlers.togglePause);
  byId('btn-speed').addEventListener('click', event => {
    event.currentTarget.textContent = `${handlers.cycleSpeed()}x`;
  });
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
    stopAar();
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
  byId('chk-day-cycle').addEventListener('change', event => handlers.setDayCycle(event.currentTarget.checked));
  byId('sel-quality').addEventListener('change', event => handlers.selectQuality(event.currentTarget.value));
  byId('fleet-list').addEventListener('click', event => {
    const prewetBtn = event.target.closest('[data-unit-prewet]');
    if (prewetBtn) {
      handlers.toggleUnitPrewet?.(prewetBtn.dataset.unitId);
      return;
    }
    const actionBtn = event.target.closest('[data-unit-action]');
    if (actionBtn) {
      handlers.stopOrRecallUnit(actionBtn.dataset.unitId);
      return;
    }
    const focusBtn = event.target.closest('[data-unit-focus]');
    if (focusBtn) {
      handlers.focusUnit(focusBtn.dataset.unitId);
    }
  });
  byId('toast').addEventListener('click', () => handlers.clickToast?.());
  byId('btn-resume-banner')?.addEventListener('click', handlers.togglePause);
  const bindPanelToggle = (btnId, panelId, expandedGlyph, collapsedGlyph) => {
    const btn = byId(btnId);
    const panel = byId(panelId);
    if (!btn || !panel) return;
    btn.addEventListener('click', () => {
      const collapsed = panel.classList.toggle('collapsed');
      btn.classList.toggle('is-collapsed', collapsed);
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.textContent = collapsed ? collapsedGlyph : expandedGlyph;
    });
  };
  bindPanelToggle('btn-toggle-left', 'left-panel', '◀', '▶');
  bindPanelToggle('btn-toggle-right', 'right-panel', '▶', '◀');
  for (const btn of document.querySelectorAll('.btn-preset')) {
    btn.addEventListener('click', () => handlers.applyPreset?.(btn.dataset.preset));
  }
  byId('btn-random-seed')?.addEventListener('click', () => handlers.randomizeSeed?.());
  byId('btn-random-mission')?.addEventListener('click', () => handlers.startRandomMission?.());
  byId('btn-menu-random-mission')?.addEventListener('click', () => handlers.startRandomMission?.());
  byId('btn-extinguish-all')?.addEventListener('click', () => handlers.extinguishAll?.());
  byId('btn-clear-units')?.addEventListener('click', () => handlers.clearUnits?.());
  byId('btn-toggle-buildings')?.addEventListener('click', () => handlers.toggleSandboxBuildings?.());
}
