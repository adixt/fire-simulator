export const HOTSPOT_TEMPERATURE_SPAN = 600;
export const VISIBLE_EMBER_HEAT = 65;
export const HOTSPOT_SURFACE_LIMIT = 155;

export function advanceHotspot(previous, trunkBurn, moisture, dt) {
  const cooling = 0.006 + moisture * 0.025;
  const remaining = previous * Math.max(0, 1 - cooling * dt);
  const heat = Math.min(HOTSPOT_TEMPERATURE_SPAN, remaining + trunkBurn * 1650);
  return trunkBurn > 0 || heat >= 15 ? heat : 0;
}

export function canRekindle(heat, peakTemperature, moisture, retardant, windSpeed, windMag) {
  return heat >= 175 && peakTemperature < HOTSPOT_SURFACE_LIMIT && moisture < 0.22
    && retardant < 0.45 && windSpeed >= 24 && windMag >= 5;
}

export function quenchHotspot(heat, cooling) {
  return heat * Math.max(0, 1 - cooling * 1.35);
}
