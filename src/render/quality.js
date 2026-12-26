export function createQualityController(applyQuality) {
  let mode = 'auto';
  let effective = 'high';
  let frames = 0;
  let elapsed = 0;
  let fps = 60;

  function setEffective(quality) {
    if (effective === quality) return;
    effective = quality;
    applyQuality(quality);
  }

  function select(quality) {
    mode = quality;
    if (mode !== 'auto') setEffective(quality);
  }

  function tick(dt) {
    frames++;
    elapsed += dt;
    if (elapsed < 0.4) return false;

    fps = Math.round(frames / elapsed);
    frames = 0;
    elapsed = 0;

    if (mode === 'auto') {
      if (fps < 30) setEffective('low');
      else if (fps < 44 && effective === 'ultra') setEffective('high');
      else if (fps > 54 && effective === 'low') setEffective('medium');
    }

    return true;
  }

  return { select, tick, get effective() { return effective; }, get fps() { return fps; } };
}
