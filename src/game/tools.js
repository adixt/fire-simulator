import { createDropRoute } from './air-drop.js';
import { worldToGrid } from '../world/coordinates.js';

const TOOL_COSTS = { water: 120, retardant: 220 };

export function createTools({
  spend, queue, inspect, spawnAircraft, canDispatchAircraft, groundFleet, showToast,
  getMaxDropLength = () => Infinity
}) {
  function charge(cost) {
    if (spend(cost)) return true;
    showToast(`Za mało punktów! Wymagane: ${cost} pkt.`);
    return false;
  }

  function airDrop(type, point, end) {
    const route = createDropRoute(point, end, { maxLength: getMaxDropLength() });
    if (canDispatchAircraft && !canDispatchAircraft(type, route)) {
      showToast(type === 'water'
        ? '✈️ Brak dostępnego Canadaira lub pasa wodnego do poboru.'
        : '✈️ Wszystkie tankowce Phos-Chek są w locie lub na przeładowaniu.');
      return;
    }
    if (!charge(TOOL_COSTS[type])) return;
    spawnAircraft(route, type);
    showToast(type === 'water'
      ? '✈️ Samolot gaśniczy na kursie zrzutu wody!'
      : '🛩️ Samolot na kursie zrzutu retardantu Phos-Chek!');
  }

  function groundOrder(tool, points) {
    const plan = groundFleet.prepare(tool, points);
    if (plan.error) {
      showToast(plan.error);
      return;
    }
    if (!charge(plan.cost)) return;
    const unit = groundFleet.dispatch(tool, plan);
    const label = unit?.label ?? plan.label ?? (tool === 'firebreak' ? 'Buldożer' : 'Wóz gaśniczy');
    if (plan.isClickDefend) {
      showToast(`🚒 ${label} jedzie na pozycję obronną.`);
    } else {
      showToast(tool === 'firebreak' ? `🚜 ${label} przyjął trasę.` : `🚒 ${label} przyjął trasę.`);
    }
  }

  const actions = {
    inspect(_point, _isDrag, { gx, gz }) {
      inspect(gx, gz);
    },
    ignite(_point, isDrag, cell) {
      queue({ action: 'ignite', ...cell, radius: 5, strength: 1 });
      if (!isDrag) showToast('🔥 Wzniecono ogień / ogień zaporowy.');
    }
  };

  return {
    airDrop, groundOrder,
    use: (tool, point, isDrag) => actions[tool](point, isDrag, worldToGrid(point.x, point.z))
  };
}
