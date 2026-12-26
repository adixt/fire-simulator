import { worldToGrid } from '../world/coordinates.js';

const TOOL_COSTS = { water: 120, retardant: 220, firebreak: 60, truck: 40 };

export function createTools({ spend, queue, inspect, spawnAircraft, spawnSmoke, showToast, playTone }) {
  function charge(cost) {
    if (spend(cost)) return true;
    showToast(`Za mało punktów! Wymagane: ${cost} pkt.`);
    return false;
  }

  function airDrop(type, point, isDrag, message) {
    if (isDrag || !charge(TOOL_COSTS[type])) return;
    spawnAircraft(point.x, point.z, type);
    showToast(message);
  }

  const actions = {
    inspect(_point, _isDrag, { gx, gz }) {
      inspect(gx, gz);
    },
    ignite(_point, isDrag, cell) {
      queue({ action: 'ignite', ...cell, radius: 5, strength: 1 });
      if (!isDrag) showToast('🔥 Wzniecono ogień / ogień zaporowy.');
    },
    water(point, isDrag) {
      airDrop('water', point, isDrag, '✈️ Samolot gaśniczy na kursie zrzutu wody!');
    },
    retardant(point, isDrag) {
      airDrop('retardant', point, isDrag, '🛩️ Zrzut czerwonego retardantu Phos-Chek!');
    },
    firebreak(_point, isDrag, cell) {
      if (!charge(isDrag ? 8 : TOOL_COSTS.firebreak)) return;
      queue({ action: 'firebreak', ...cell, radius: 4, strength: 1 });
      if (!isDrag) playTone(110, 75, 0.25, 'sawtooth', 0.08);
    },
    truck(point, isDrag, cell) {
      if (!charge(isDrag ? 8 : TOOL_COSTS.truck)) return;
      queue({ action: 'water', ...cell, radius: 5, strength: 0.85 });
      spawnSmoke(point.x, point.y + 1.5, point.z, 3.2, true);
    }
  };

  return (tool, point, isDrag) => actions[tool](point, isDrag, worldToGrid(point.x, point.z));
}
