import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AudioEngine } from '../../src/audio/engine.js';

class AudioNode {
  constructor() {
    this.frequency = {};
    this.Q = {};
  }

  connect(node) {
    this.target = node;
    return node;
  }

  start() {}
  stop() {}
}

class Gain extends AudioNode {
  gain = {
    value: 0,
    setTargetAtTime: value => { this.gain.value = value; },
    setValueAtTime: value => { this.gain.value = value; },
    exponentialRampToValueAtTime() {}
  };
}

test('master gain controls ambience and effects and retains the selected volume after mute', t => {
  const gains = [];
  const originalWindow = globalThis.window;
  globalThis.window = {
    AudioContext: class {
      state = 'running';
      currentTime = 1;
      sampleRate = 100;
      destination = {};
      createBuffer() { return { getChannelData: () => new Float32Array(this.sampleRate * 2) }; }
      createBufferSource() { return new AudioNode(); }
      createBiquadFilter() { return new AudioNode(); }
      createGain() {
        const node = new Gain();
        gains.push(node);
        return node;
      }
      createOscillator() {
        const node = new AudioNode();
        node.frequency = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
        return node;
      }
    }
  };
  t.after(() => { globalThis.window = originalWindow; });

  const audio = new AudioEngine();
  audio.setVolume(0.35);
  assert.equal(audio.toggle(), true);
  audio.update(6, 18, 0.05);
  audio.playTone(300, 100, 0.2);
  assert.equal(gains.length, 5);
  assert.equal(gains[0].target, audio.ctx.destination);
  assert.ok(gains.slice(1).every(gain => gain.target === gains[0]));
  assert.equal(gains[0].gain.value, 0.35);
  assert.equal(audio.toggle(), false);
  audio.setVolume(0.65);
  assert.equal(gains[0].gain.value, 0);
  assert.equal(audio.toggle(), true);
  assert.equal(gains[0].gain.value, 0.65);
});
