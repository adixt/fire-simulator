import { createDropRoute } from './air-drop.js';
import { worldToGrid } from '../world/coordinates.js';

const TOOL_COSTS = { water: 120, retardant: 220, heli: 75, backburn: 15, backburnDrag: 8 };

export function createTools({
  spend, queue, inspect, spawnAircraft, canDispatchAircraft, groundFleet, showToast,
  getMaxDropLength = () => Infinity,
  dispatchHelicopter = () => null,
  canDispatchHelicopter = () => false,
  getSelectedUnitId = () => null,
  onGroundDispatched = null,
  isCampaign = () => false,
  sfx = {}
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

  function groundOrder(tool, points, { append = false } = {}) {
    const preferredUnitId = getSelectedUnitId();
    const options = {};
    if (preferredUnitId) options.preferredUnitId = preferredUnitId;
    if (append) options.append = true;
    const plan = groundFleet.prepare(tool, points, Object.keys(options).length ? options : undefined);
    if (plan.error) {
      showToast(plan.error);
      return;
    }
    if (!charge(plan.cost)) return;
    const unit = groundFleet.dispatch(tool, plan);
    onGroundDispatched?.(unit);
    const label = unit?.label ?? plan.label ?? (tool === 'firebreak' ? 'Buldożer' : 'Wóz gaśniczy');
    if (tool === 'truck') sfx.onTruckDispatch?.();
    if (plan.append) {
      showToast(`📋 ${label}: dodano kolejne zadanie do kolejki (${unit?.queuedOrders?.length ?? 1}).`);
    } else if (plan.isClickDefend) {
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
      if (isCampaign()) {
        if (!charge(isDrag ? TOOL_COSTS.backburnDrag : TOOL_COSTS.backburn)) return;
        queue({ action: 'backburn', ...cell, radius: 3, strength: 1 });
        if (!isDrag) showToast('🔥 Wypalanie przeciwognia (pas przyziemny).');
        return;
      }
      queue({ action: 'ignite', ...cell, radius: 5, strength: 1 });
      if (!isDrag) showToast('🔥 Wzniecono ogień / ogień zaporowy.');
    },
    heli(point) {
      if (!canDispatchHelicopter(point)) {
        showToast('🚁 Brak dostępnego śmigłowca lub źródła wody do nabrania.');
        return;
      }
      if (!charge(TOOL_COSTS.heli)) return;
      dispatchHelicopter(point);
      sfx.onHeliDispatch?.();
      showToast('🚁 Śmigłowiec Bambi Bucket w drodze do zrzutu!');
    }
  };

  return {
    airDrop, groundOrder,
    use: (tool, point, isDrag) => actions[tool](point, isDrag, worldToGrid(point.x, point.z))
  };
}
