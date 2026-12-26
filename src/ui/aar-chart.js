import { formatTime } from './format.js';

export function drawAarChart(ctx, canvas, samples, activeIndex) {
  if (!ctx || !canvas) return;
  const width = canvas.width;
  const height = canvas.height;
  const pad = { top: 24, right: 44, bottom: 26, left: 46 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  ctx.fillStyle = '#0a111a';
  ctx.fillRect(0, 0, width, height);

  if (!samples.length) {
    ctx.fillStyle = '#8ea3be';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Brak zarejestrowanych danych.', width / 2, height / 2);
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

  ctx.strokeStyle = 'rgba(130, 170, 220, 0.14)';
  ctx.lineWidth = 1;
  ctx.font = '10px ui-monospace, monospace';
  for (let step = 0; step <= 4; step++) {
    const y = pad.top + (innerH * step) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + innerW, y);
    ctx.stroke();

    const mwVal = maxPower * (1 - step / 4);
    ctx.fillStyle = '#ff9c6e';
    ctx.textAlign = 'right';
    ctx.fillText(mwVal.toFixed(mwVal >= 100 ? 0 : 1), pad.left - 6, y + 3);

    const rateVal = maxSpread * (1 - step / 4);
    ctx.fillStyle = '#38d9f5';
    ctx.textAlign = 'left';
    ctx.fillText(rateVal.toFixed(1), pad.left + innerW + 6, y + 3);
  }

  ctx.fillStyle = '#8ea3be';
  ctx.textAlign = 'center';
  for (let step = 0; step <= 4; step++) {
    const t = startTime + (timeSpan * step) / 4;
    ctx.fillText(formatTime(t), xOf(t), height - 8);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ff8a4c';
  ctx.fillText('● Moc (MW)', pad.left, 14);
  ctx.fillStyle = '#38d9f5';
  ctx.fillText('● Tempo (ha/min)', pad.left + 84, 14);

  ctx.beginPath();
  ctx.moveTo(xOf(samples[0].time), pad.top + innerH);
  for (const s of samples) ctx.lineTo(xOf(s.time), yPower(s.powerMW));
  ctx.lineTo(xOf(samples.at(-1).time), pad.top + innerH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 138, 76, 0.22)';
  ctx.fill();

  strokeSeries(ctx, samples, s => xOf(s.time), s => yPower(s.powerMW), '#ff8a4c', 2);
  strokeSeries(ctx, samples, s => xOf(s.time), s => ySpread(s.spreadRateHaMin), '#38d9f5', 1.75);

  const markerSample = samples[Math.min(samples.length - 1, Math.max(0, activeIndex))];
  const mx = xOf(markerSample.time);
  ctx.beginPath();
  ctx.moveTo(mx, pad.top);
  ctx.lineTo(mx, pad.top + innerH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function strokeSeries(ctx, samples, xOf, yOf, color, lineWidth) {
  ctx.beginPath();
  samples.forEach((sample, i) => {
    if (i === 0) ctx.moveTo(xOf(sample), yOf(sample));
    else ctx.lineTo(xOf(sample), yOf(sample));
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}
