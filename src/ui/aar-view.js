const SPEEDS = [4, 8, 16];

function formatTime(seconds) {
  const safe = Math.max(0, seconds || 0);
  const minutes = String(Math.floor(safe / 60)).padStart(2, '0');
  const remainder = String(Math.floor(safe % 60)).padStart(2, '0');
  return `${minutes}:${remainder}`;
}

export function createAarView() {
  const chartCanvas = document.getElementById('aar-chart');
  const timelapseCanvas = document.getElementById('aar-timelapse');
  const playBtn = document.getElementById('btn-aar-play');
  const speedBtn = document.getElementById('btn-aar-speed');
  const slider = document.getElementById('sl-aar-frame');
  const timeLabel = document.getElementById('aar-time');

  const chartCtx = chartCanvas?.getContext('2d');
  const timelapseCtx = timelapseCanvas?.getContext('2d');
  let frameCanvas;
  let frameCtx;
  let summary = null;
  let activeIndex = 0;
  let playing = false;
  let speedIndex = 1; // 8x default
  let simCursor = 0;
  let lastTick = 0;
  let rafId = 0;

  function drawChart(samples, index) {
    if (!chartCtx || !chartCanvas) return;
    const width = chartCanvas.width;
    const height = chartCanvas.height;
    const pad = { top: 24, right: 44, bottom: 26, left: 46 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;

    chartCtx.fillStyle = '#0a111a';
    chartCtx.fillRect(0, 0, width, height);

    if (!samples.length) {
      chartCtx.fillStyle = '#8ea3be';
      chartCtx.font = '12px system-ui, sans-serif';
      chartCtx.textAlign = 'center';
      chartCtx.fillText('Brak zarejestrowanych danych.', width / 2, height / 2);
      return;
    }

    const startTime = samples[0].time;
    const endTime = Math.max(startTime + 1, samples.at(-1).time);
    const timeSpan = endTime - startTime;
    const maxPower = Math.max(10, ...samples.map(s => s.powerMW)) * 1.1;
    const maxSpread = Math.max(0.5, ...samples.map(s => s.spreadRateHaMin)) * 1.15;

    const xOf = t => pad.left + ((t - startTime) / timeSpan) * innerW;
    const yPower = mw => pad.top + innerH - (mw / maxPower) * innerH;
    const ySpread = rate => pad.top + innerH - (rate / maxSpread) * innerH;

    // Grid
    chartCtx.strokeStyle = 'rgba(130, 170, 220, 0.14)';
    chartCtx.lineWidth = 1;
    chartCtx.font = '10px ui-monospace, monospace';
    for (let step = 0; step <= 4; step++) {
      const y = pad.top + (innerH * step) / 4;
      chartCtx.beginPath();
      chartCtx.moveTo(pad.left, y);
      chartCtx.lineTo(pad.left + innerW, y);
      chartCtx.stroke();

      const mwVal = maxPower * (1 - step / 4);
      chartCtx.fillStyle = '#ff9c6e';
      chartCtx.textAlign = 'right';
      chartCtx.fillText(mwVal.toFixed(mwVal >= 100 ? 0 : 1), pad.left - 6, y + 3);

      const rateVal = maxSpread * (1 - step / 4);
      chartCtx.fillStyle = '#38d9f5';
      chartCtx.textAlign = 'left';
      chartCtx.fillText(rateVal.toFixed(1), pad.left + innerW + 6, y + 3);
    }

    // Time ticks
    chartCtx.fillStyle = '#8ea3be';
    chartCtx.textAlign = 'center';
    for (let step = 0; step <= 4; step++) {
      const t = startTime + (timeSpan * step) / 4;
      chartCtx.fillText(formatTime(t), xOf(t), height - 8);
    }

    // Legend
    chartCtx.textAlign = 'left';
    chartCtx.fillStyle = '#ff8a4c';
    chartCtx.fillText('● Moc (MW)', pad.left, 14);
    chartCtx.fillStyle = '#38d9f5';
    chartCtx.fillText('● Tempo (ha/min)', pad.left + 84, 14);

    // Power area + line
    chartCtx.beginPath();
    chartCtx.moveTo(xOf(samples[0].time), pad.top + innerH);
    for (const s of samples) chartCtx.lineTo(xOf(s.time), yPower(s.powerMW));
    chartCtx.lineTo(xOf(samples.at(-1).time), pad.top + innerH);
    chartCtx.closePath();
    chartCtx.fillStyle = 'rgba(255, 138, 76, 0.22)';
    chartCtx.fill();

    chartCtx.beginPath();
    samples.forEach((s, i) => {
      if (i === 0) chartCtx.moveTo(xOf(s.time), yPower(s.powerMW));
      else chartCtx.lineTo(xOf(s.time), yPower(s.powerMW));
    });
    chartCtx.strokeStyle = '#ff8a4c';
    chartCtx.lineWidth = 2;
    chartCtx.stroke();

    // Spread rate line
    chartCtx.beginPath();
    samples.forEach((s, i) => {
      if (i === 0) chartCtx.moveTo(xOf(s.time), ySpread(s.spreadRateHaMin));
      else chartCtx.lineTo(xOf(s.time), ySpread(s.spreadRateHaMin));
    });
    chartCtx.strokeStyle = '#38d9f5';
    chartCtx.lineWidth = 1.75;
    chartCtx.stroke();

    // Playback marker
    const markerSample = samples[Math.min(samples.length - 1, Math.max(0, index))];
    const mx = xOf(markerSample.time);
    chartCtx.beginPath();
    chartCtx.moveTo(mx, pad.top);
    chartCtx.lineTo(mx, pad.top + innerH);
    chartCtx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    chartCtx.lineWidth = 1;
    chartCtx.stroke();
  }

  function drawFrame(frame) {
    if (!timelapseCtx || !timelapseCanvas) return;
    if (!frame?.data) {
      timelapseCtx.fillStyle = '#0a111a';
      timelapseCtx.fillRect(0, 0, timelapseCanvas.width, timelapseCanvas.height);
      return;
    }
    if (!frameCanvas) {
      frameCanvas = document.createElement('canvas');
      frameCtx = frameCanvas.getContext('2d');
    }
    if (frameCanvas.width !== frame.width || frameCanvas.height !== frame.height) {
      frameCanvas.width = frame.width;
      frameCanvas.height = frame.height;
    }
    const image = new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height);
    frameCtx.putImageData(image, 0, 0);
    timelapseCtx.imageSmoothingEnabled = false;
    timelapseCtx.clearRect(0, 0, timelapseCanvas.width, timelapseCanvas.height);
    timelapseCtx.drawImage(frameCanvas, 0, 0, timelapseCanvas.width, timelapseCanvas.height);
  }

  function renderAt(index) {
    if (!summary) return;
    const maxIndex = Math.max(0, summary.frames.length - 1);
    activeIndex = Math.min(maxIndex, Math.max(0, index));
    const frame = summary.frames[activeIndex];
    const time = frame?.time ?? summary.samples[activeIndex]?.time ?? 0;
    if (slider) slider.value = String(activeIndex);
    if (timeLabel) timeLabel.textContent = formatTime(time);
    drawFrame(frame);
    drawChart(summary.samples, activeIndex);
  }

  function updatePlayButton() {
    if (playBtn) playBtn.textContent = playing ? '⏸' : '▶';
  }

  function stopLoop() {
    playing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    updatePlayButton();
  }

  function tick(now) {
    if (!playing || !summary) return;
    const dt = Math.min(0.1, Math.max(0, (now - lastTick) * 0.001));
    lastTick = now;

    const frames = summary.frames;
    const endTime = frames.at(-1)?.time ?? 0;
    simCursor += dt * SPEEDS[speedIndex];
    if (simCursor >= endTime) {
      simCursor = endTime;
      renderAt(frames.length - 1);
      stopLoop();
      return;
    }

    let nextIndex = activeIndex;
    while (nextIndex + 1 < frames.length && frames[nextIndex + 1].time <= simCursor) {
      nextIndex++;
    }
    renderAt(nextIndex);
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (!summary || summary.frames.length <= 1) return;
    const frames = summary.frames;
    if (activeIndex >= frames.length - 1) {
      activeIndex = 0;
      simCursor = frames[0].time;
    } else {
      simCursor = frames[activeIndex].time;
    }
    playing = true;
    lastTick = performance.now();
    updatePlayButton();
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  playBtn?.addEventListener('click', () => {
    if (playing) stopLoop();
    else startLoop();
  });

  speedBtn?.addEventListener('click', () => {
    speedIndex = (speedIndex + 1) % SPEEDS.length;
    speedBtn.textContent = `${SPEEDS[speedIndex]}x`;
  });

  slider?.addEventListener('input', () => {
    if (!summary) return;
    stopLoop();
    const index = Number(slider.value);
    simCursor = summary.frames[index]?.time ?? 0;
    renderAt(index);
  });

  function show(aarSummary) {
    stopLoop();
    summary = aarSummary ?? { samples: [], frames: [], peakPowerMW: 0, peakSpreadRateHaMin: 0, avgSpreadRateHaMin: 0 };
    if (slider) {
      slider.max = String(Math.max(0, summary.frames.length - 1));
      slider.value = '0';
      slider.disabled = summary.frames.length <= 1;
    }
    if (speedBtn) speedBtn.textContent = `${SPEEDS[speedIndex]}x`;
    renderAt(0);
    if (summary.frames.length > 1) startLoop();
  }

  return { show, stop: stopLoop };
}
