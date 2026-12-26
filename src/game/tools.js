import { createDropRoute } from './air-drop.js';
import { worldToGrid } from '../world/coordinates.js';

const TOOL_COSTS = { water: 120, retardant: 220 };

export function createTools({ spend, queue, inspect, spawnAircraft, canDispatchAircraft, groundFleet, showToast }) {
  function charge(cost) {
    if (spend(cost)) return true;
    showToast(`Za mało punktów! Wymagane: ${cost} pkt.`);
    return false;
  }

  function airDrop(type, point, end) {
    const route = createDropRoute(point, end);
    if (canDispatchAircraft && !canDispatchAircraft(type, route)) {
      showToast(type === 'water'
        ? '✈️ Brak dostępnego Canadaira lub pasa wodnego do poboru.'
        : '✈️ Samolot jest aktualnie niedostępny.');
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
    groundFleet.dispatch(tool, plan);
    showToast(tool === 'firebreak' ? '🚜 Buldożer przyjął trasę.' : '🚒 Wóz gaśniczy przyjął trasę.');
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
