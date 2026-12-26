import { FLIR_MAX, FLIR_STOPS, flirPosition } from '../render/flir-palette.js';

export function setupFlirLegend(bar, ticksContainer) {
  const stops = FLIR_STOPS.map(({ color, temperature }) => `${color} ${flirPosition(temperature)}%`).join(', ');
  bar.style.backgroundImage = `linear-gradient(to right, ${stops})`;
  const linear = `linear-gradient(to right in srgb-linear, ${stops})`;
  if (CSS.supports('background-image', linear)) bar.style.backgroundImage = linear;

  const ticks = FLIR_STOPS.map(({ temperature }) => {
    const label = document.createElement('span');
    label.style.left = `${flirPosition(temperature)}%`;
    label.textContent = temperature === FLIR_MAX ? `≥${temperature}` : String(temperature);
    return label;
  });
  ticksContainer.replaceChildren(...ticks);
}
