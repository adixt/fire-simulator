export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.fireGain = null;
    this.windGain = null;
    this.masterGain = null;
    this.volume = 1;
    this.crackleTimer = 0;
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

  update(powerMW, windSpeed, dt) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const fLvl = Math.min(0.45, Math.sqrt(powerMW / 60) * 0.25);
    const wLvl = Math.min(0.18, (windSpeed / 60) * 0.16);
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
