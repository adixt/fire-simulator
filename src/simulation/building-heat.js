const ALERT_DISTANCE = 11;

export function measureBuildingHeat({ N, CELL, Tg, Tu, Tc }, buildingCells) {
  if (!buildingCells.length) return { buildingTemps: null, nearbyTemps: null };

  const radius = Math.ceil(ALERT_DISTANCE / CELL);
  const radiusSquared = (ALERT_DISTANCE / CELL) ** 2;
  const buildingTemps = new Float32Array(buildingCells.length);
  const nearbyTemps = new Float32Array(buildingCells.length);

  for (const [index, i] of buildingCells.entries()) {
    buildingTemps[index] = Math.max(Tg[i], Tu[i], Tc[i]);
    let nearby = buildingTemps[index];
    const gx = i % N;
    const gz = Math.floor(i / N);
    for (let z = Math.max(0, gz - radius); z <= Math.min(N - 1, gz + radius); z++) {
      for (let x = Math.max(0, gx - radius); x <= Math.min(N - 1, gx + radius); x++) {
        if ((x - gx) ** 2 + (z - gz) ** 2 > radiusSquared) continue;
        const cell = z * N + x;
        nearby = Math.max(nearby, Tg[cell], Tu[cell], Tc[cell]);
      }
    }
    nearbyTemps[index] = nearby;
  }
  return { buildingTemps, nearbyTemps };
}
