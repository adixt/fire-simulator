export const DEFAULT_INTERVAL = 2.0;
export const MAX_FRAMES = 120;
export const TIMELAPSE_SIZE = 112;

function decimate(list) {
  if (list.length <= 2) return list;
  const result = [];
  for (let i = 0; i < list.length; i += 2) {
    result.push(list[i]);
  }
  const last = list.at(-1);
  if (result.at(-1) !== last) result.push(last);
  return result;
}

export function createAarRecorder({ interval = DEFAULT_INTERVAL, maxFrames = MAX_FRAMES } = {}) {
  let samples = [];
  let frames = [];
  let nextCapture = 0;
  let stepInterval = interval;
  let lastSample = null;

  function reset() {
    samples = [];
    frames = [];
    nextCapture = 0;
    stepInterval = interval;
    lastSample = null;
  }

  function pushEntry(elapsed, stats, captureFrame) {
    const dt = lastSample ? elapsed - lastSample.time : 0;
    const spreadRateHaMin = dt > 0
      ? Math.max(0, (stats.burnedHa - lastSample.burnedHa) / dt * 60)
      : 0;
    const sample = {
      time: elapsed,
      powerMW: stats.totalPowerMW ?? 0,
      burnedHa: stats.burnedHa ?? 0,
      spreadRateHaMin
    };
    samples.push(sample);
    lastSample = sample;

    if (captureFrame) {
      const frame = captureFrame();
      if (frame?.data) {
        frames.push({ time: elapsed, width: frame.width, height: frame.height, data: frame.data });
      }
    }

    if (samples.length > maxFrames) {
      samples = decimate(samples);
      frames = decimate(frames);
      stepInterval *= 2;
      lastSample = samples.at(-1) ?? null;
    }

    nextCapture = elapsed + stepInterval;
  }

  function record(elapsed, stats, captureFrame) {
    if (samples.length > 0 && elapsed < nextCapture) return false;
    pushEntry(elapsed, stats, captureFrame);
    return true;
  }

  function finalize(elapsed, stats, captureFrame) {
    if (!lastSample || elapsed > lastSample.time + 0.05) {
      pushEntry(elapsed, stats, captureFrame);
    }
  }

  function summarize() {
    let peakPowerMW = 0;
    let peakSpreadRateHaMin = 0;
    let spreadSum = 0;
    let spreadCount = 0;
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      if (sample.powerMW > peakPowerMW) peakPowerMW = sample.powerMW;
      if (sample.spreadRateHaMin > peakSpreadRateHaMin) peakSpreadRateHaMin = sample.spreadRateHaMin;
      if (i > 0) {
        spreadSum += sample.spreadRateHaMin;
        spreadCount++;
      }
    }
    return {
      samples: [...samples],
      frames: [...frames],
      peakPowerMW,
      peakSpreadRateHaMin,
      avgSpreadRateHaMin: spreadCount > 0 ? spreadSum / spreadCount : 0
    };
  }

  return { reset, record, finalize, summarize };
}
