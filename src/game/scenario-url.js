import { MISSIONS } from './scenarios.js';

function parseIntParam(params, key) {
  if (!params.has(key)) return null;
  const raw = params.get(key).trim();
  if (!/^-?\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isSafeInteger(value) ? value : null;
}

const clampInt = (value, min, max) => Math.min(max, Math.max(min, value));

export function parseScenarioParams(search) {
  const params = new URLSearchParams(search);
  const rawMission = params.get('mission');
  const id = rawMission && Object.hasOwn(MISSIONS, rawMission) ? rawMission : 'sandbox';
  const overrides = {};
  let hasParams = Boolean(rawMission && Object.hasOwn(MISSIONS, rawMission));

  const seed = parseIntParam(params, 'seed');
  if (seed !== null && seed >= 1 && seed <= 999_999_999) {
    overrides.seed = seed;
    hasParams = true;
  }

  const wind = parseIntParam(params, 'wind');
  if (wind !== null) {
    overrides.windSpeed = clampInt(wind, 0, 60);
    hasParams = true;
  }

  const dir = parseIntParam(params, 'dir');
  if (dir !== null) {
    overrides.windDir = ((dir % 360) + 360) % 360;
    hasParams = true;
  }

  const rh = parseIntParam(params, 'rh');
  if (rh !== null) {
    overrides.rh = clampInt(rh, 8, 85);
    hasParams = true;
  }

  const hour = parseIntParam(params, 'hour');
  if (hour !== null) {
    overrides.startHour = clampInt(hour, 0, 23);
    hasParams = true;
  }

  const rain = parseIntParam(params, 'rain');
  if (rain !== null) {
    overrides.rain = clampInt(rain, 0, 100);
    hasParams = true;
  }

  return { id, overrides, hasParams };
}

export function applyScenarioOverrides(baseScenario, overrides = {}) {
  return { ...baseScenario, ...overrides };
}

export function buildScenarioUrl(baseUrl, scenario, weather) {
  const url = new URL(baseUrl);
  const params = new URLSearchParams();
  const id = Object.hasOwn(MISSIONS, scenario.id) ? scenario.id : 'sandbox';
  params.set('mission', id);
  params.set('seed', String(scenario.seed));
  params.set('wind', String(Math.round(weather?.windSpeed ?? scenario.windSpeed)));
  params.set('dir', String(((Math.round(weather?.windDir ?? scenario.windDir) % 360) + 360) % 360));
  params.set('rh', String(Math.round(weather?.rh ?? scenario.rh)));
  const rain = clampInt(Math.round(weather?.rain ?? scenario.rain ?? 0), 0, 100);
  if (rain > 0) params.set('rain', String(rain));
  if (scenario.startHour !== undefined) {
    params.set('hour', String(clampInt(Math.round(scenario.startHour), 0, 23)));
  }
  url.search = params.toString();
  return url.toString();
}
