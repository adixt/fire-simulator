export function createSnapshotHandler({
  textures, mission, layers, hud, playTone, quality, sampleHeight, drawMinimap, aarRecorder, captureFrame
}) {
  return function handleSnapshot(snapshot) {
    textures.upload(snapshot);
    for (const event of snapshot.stats.spottingEvents) {
      layers.particles.spawnSpottingEmber(event, sampleHeight);
    }
    for (const event of snapshot.stats.fallingEvents) {
      layers.forest.triggerTreeFall(event);
    }
    if (snapshot.stats.steamEvents.length) {
      let mostEvaporated = 0;
      for (const event of snapshot.stats.steamEvents) {
        layers.particles.spawnAirDropSteam(event, sampleHeight);
        mostEvaporated = Math.max(mostEvaporated, event.fraction);
      }
      hud.showDropReport(mostEvaporated);
    }

    const { destroyedIndices, newAlerts } = mission.recordSnapshot(snapshot);
    for (const index of destroyedIndices) layers.buildings.markDestroyed(index);
    if (destroyedIndices.length) {
      const b = mission.buildings?.[destroyedIndices[0]];
      hud.showToast('⚠️ Obiekt spłonął! Wzmocnij obronę!', b ? { focus: { x: b.x, z: b.z } } : undefined);
      playTone(420, 160, 0.45, 'sawtooth', 0.14);
    } else if (newAlerts) {
      const b = mission.buildings?.find(item => item.threatened);
      hud.showToast(
        newAlerts === 1 ? '⚠️ Ogień zbliża się do obiektu!' : '⚠️ Ogień zbliża się do kilku obiektów!',
        b ? { focus: { x: b.x, z: b.z } } : undefined
      );
      playTone(650, 435, 0.32, 'triangle', 0.12);
    }

    layers.flames.update(textures, sampleHeight, quality.effective);
    drawMinimap();
    aarRecorder.record(mission.elapsed, mission.stats, captureFrame);
  };
}
