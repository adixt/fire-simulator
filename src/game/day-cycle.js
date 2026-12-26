export const DAY_LENGTH_SECONDS = 144;
export const DEFAULT_START_HOUR = 8;
export const STATIC_DAY_HOUR = 10;

export function sampleStaticDay(base) {
  const sunAngle = (STATIC_DAY_HOUR - 6) * Math.PI / 12;
  const elevation = Math.sin(sunAngle);
  return {
    time: `${String(STATIC_DAY_HOUR).padStart(2, '0')}:00`,
    phase: 'Stały dzień',
    sunAngle,
    elevation,
    daylight: 1,
    twilight: 0,
    weather: {
      windSpeed: base.windSpeed,
      windDir: base.windDir,
      rh: base.rh,
      burnPeriod: 0
    }
  };
}

function smoothstep(low, high, value) {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

function dayPhase(hour) {
  if (hour < 5 || hour >= 20) return 'Noc';
  if (hour < 7) return 'Świt';
  if (hour >= 17) return 'Zmierzch';
  if (hour >= 10 && hour < 15) return 'Południe';
  return 'Dzień';
}

export function sampleDayCycle(elapsed, base, startHour = DEFAULT_START_HOUR) {
  const minutes = Math.floor((startHour * 60 + elapsed * 1440 / DAY_LENGTH_SECONDS) % 1440);
  const hour = (startHour + elapsed * 24 / DAY_LENGTH_SECONDS) % 24;
  const sunAngle = (hour - 6) * Math.PI / 12;
  const elevation = Math.sin(sunAngle);
  const daylight = smoothstep(-0.15, 0.65, elevation);
  const twilight = 1 - smoothstep(0, 0.34, Math.abs(elevation - 0.05));
  const night = 1 - smoothstep(-0.18, 0.24, elevation);
  const burnPeriod = smoothstep(0.64, 0.98, elevation);
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mins = String(minutes % 60).padStart(2, '0');

  return {
    time: `${hours}:${mins}`,
    phase: dayPhase(hour),
    sunAngle,
    elevation,
    daylight,
    twilight,
    weather: {
      windSpeed: Math.min(60, base.windSpeed * (1 - 0.44 * night + 0.12 * burnPeriod)),
      windDir: base.windDir,
      rh: Math.min(95, Math.max(8, base.rh + 20 * night - 10 * burnPeriod)),
      burnPeriod
    }
  };
}
