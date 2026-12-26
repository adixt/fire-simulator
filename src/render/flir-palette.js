import { Color } from 'three';
import { T_AMB, SURFACE_TEMPERATURE_SPAN, CROWN_TEMPERATURE_SPAN } from '../simulation/temperature.js';
import { HOTSPOT_TEMPERATURE_SPAN } from '../simulation/hotspots.js';

export const FLIR_MIN = T_AMB;
export const FLIR_MAX = 1000;
export const FLIR_STOPS = [
  { temperature: FLIR_MIN, color: '#26205e' },
  { temperature: 250, color: '#8b43b9' },
  { temperature: 500, color: '#e94563' },
  { temperature: 780, color: '#ffb346' },
  { temperature: FLIR_MAX, color: '#fff7de' }
];

export function flirPosition(temperature) {
  return (temperature - FLIR_MIN) / (FLIR_MAX - FLIR_MIN) * 100;
}

const colorDeclarations = FLIR_STOPS.map(({ color }, index) => {
  const rgb = new Color(color).toArray().map(channel => channel.toFixed(7));
  return `vec3 c${index} = vec3(${rgb.join(', ')});`;
});
const colorRanges = FLIR_STOPS.slice(1).map(({ temperature }, index) => {
  const low = FLIR_STOPS[index].temperature;
  return `if (t <= ${temperature}.0) return mix(c${index}, c${index + 1}, (t - ${low}.0) / ${temperature - low}.0);`;
});

export const FLIR_GLSL = `
float decodeTemperature(float surface, float canopy, float embers) {
  float exposed = max(surface * ${SURFACE_TEMPERATURE_SPAN}.0, canopy * ${CROWN_TEMPERATURE_SPAN}.0);
  return ${T_AMB}.0 + max(exposed, embers * ${HOTSPOT_TEMPERATURE_SPAN}.0);
}

vec3 flirIronbow(float temperature) {
  float t = clamp(temperature, ${FLIR_MIN}.0, ${FLIR_MAX}.0);
  ${colorDeclarations.join('\n  ')}
  ${colorRanges.join('\n  ')}
  return c${FLIR_STOPS.length - 1};
}
`;
