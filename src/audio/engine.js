export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.fireGain = null;
    this.windGain = null;
    this.masterGain = null;
    this.volume = 1;
    this.crackleTimer = 0;
    this.noiseBuf = null;
  }

  toggle() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.04 * white) / 1.04;
        data[i] = last * 3.2;
      }
      this.noiseBuf = noiseBuf;

      const fireSrc = this.ctx.createBufferSource();
      fireSrc.buffer = noiseBuf;
      fireSrc.loop = true;
      const fireFilter = this.ctx.createBiquadFilter();
      fireFilter.type = 'lowpass';
      fireFilter.frequency.value = 260;
      this.fireGain = this.ctx.createGain();
      this.fireGain.gain.value = 0;
      fireSrc.connect(fireFilter).connect(this.fireGain).connect(this.masterGain);
      fireSrc.start();

      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 540;
      windFilter.Q.value = 2.4;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(windFilter).connect(this.windGain).connect(this.masterGain);
      windSrc.start();
    }

    this.enabled = !this.enabled;
    if (this.enabled && this.ctx.state === 'suspended') this.ctx.resume();
    this.updateMasterGain();
    if (!this.enabled) {
      this.fireGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    }
    return this.enabled;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    this.updateMasterGain();
  }

  updateMasterGain() {
    if (!this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.045);
  }

  update(powerMW, windSpeed, dt, rain = 0) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const fLvl = Math.min(0.45, Math.sqrt(powerMW / 60) * 0.25);
    const rainAmt = Math.max(0, Math.min(1, rain ?? 0));
    const wLvl = Math.min(0.24, (windSpeed / 60) * 0.16 + rainAmt * 0.11);
    this.fireGain.gain.setTargetAtTime(fLvl, now, 0.15);
    this.windGain.gain.setTargetAtTime(wLvl, now, 0.2);

    this.crackleTimer -= dt;
    if (powerMW > 2 && this.crackleTimer <= 0) {
      this.crackleTimer = Math.max(0.05, 0.35 - powerMW * 0.003) * (0.5 + Math.random());
      this.playCrackle(Math.min(0.16, 0.04 + powerMW * 0.001));
    }
  }

  playCrackle(vol) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(900 + Math.random() * 1800, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(140, this.ctx.currentTime + 0.035);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.04);
    osc.connect(g).connect(this.masterGain);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.045);
  }

  playFilteredNoise(filterType, freqStart, freqEnd, q, dur, vol) {
    if (!this.enabled || !this.ctx || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    if (typeof filter.frequency.setValueAtTime === 'function') {
      filter.frequency.setValueAtTime(freqStart, now);
      filter.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
    } else {
      filter.frequency.value = freqStart;
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.03);
  }

  playWaterSpray(intensity = 1) {
    this.playFilteredNoise('bandpass', 1800, 1200, 1.4, 0.26, 0.08 * intensity);
  }

  playBulldozerScrape() {
    if (!this.enabled || !this.ctx) return;
    this.playFilteredNoise('lowpass', 240, 140, 1.0, 0.22, 0.065);
    this.playTone(68, 46, 0.18, 'sawtooth', 0.04);
  }

  playAirSplash(isRetardant = false) {
    this.playFilteredNoise(
      'bandpass',
      isRetardant ? 860 : 1200,
      isRetardant ? 300 : 440,
      1.1,
      0.42,
      0.095
    );
  }

  playSirenBlip() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [offset, freq] of [[0, 560], [0.11, 760]]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + offset + 0.1);
      g.gain.setValueAtTime(0.05, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.12);
    }
  }

  playHeliChop() {
    if (!this.enabled || !this.ctx) return;
    this.playTone(98, 62, 0.24, 'triangle', 0.065);
    this.playFilteredNoise('lowpass', 320, 180, 1.0, 0.2, 0.04);
  }

  playTone(freqStart, freqEnd, dur, type = 'sawtooth', vol = 0.12) {
    if (!this.enabled || !this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, this.ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(g).connect(this.masterGain);
    osc.start();
    osc.stop(this.ctx.currentTime + dur + 0.02);
  }
}
