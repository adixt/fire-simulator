import { applyScenarioOverrides, buildScenarioUrl, parseScenarioParams } from '../game/scenario-url.js';
import { MISSIONS } from '../game/scenarios.js';

export function resolveInitialScenario(search) {
  const params = parseScenarioParams(search);
  return params.hasParams
    ? applyScenarioOverrides(MISSIONS[params.id], params.overrides)
    : MISSIONS.sandbox;
}

export function clearScenarioQuery() {
  try {
    const url = new URL(window.location.href);
    if (url.search) {
      url.search = '';
      window.history.replaceState(null, '', url.toString());
    }
  } catch { /* ignore history restrictions */ }
}

export function shareScenarioUrl(scenario, weather, showToast) {
  const url = buildScenarioUrl(window.location.href, scenario, weather);
  try {
    window.history.replaceState(null, '', url);
  } catch { /* ignore history restrictions */ }
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(
      () => showToast('🔗 Link do scenariusza skopiowany do schowka!'),
      () => showToast('🔗 Zaktualizowano link scenariusza w pasku adresu.')
    );
  } else {
    showToast('🔗 Zaktualizowano link scenariusza w pasku adresu.');
  }
}
