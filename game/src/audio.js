// Solstice Wings — pure Web Audio API procedural sound engine:
// turbine hum, compressor whine, jet wash/wind rush, ring combo chimes,
// landing gear actuators, touchdown chirp, arrestor catch, stall horn, and crash impact.

import { clamp } from './math.js';

export function createFlightAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let turbineOsc = null;
  let whineOsc = null;
  let turbineGain = null;
  let whineGain = null;
  let jetNoiseGain = null;
  let jetFilter = null;
  let muted = false;
  let initialized = false;
  let stallBeepTimer = 0;

  function ensureStarted() {
    if (initialized) {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.35;
      masterGain.connect(ctx.destination);

      // Low turbine core oscillator
      turbineOsc = ctx.createOscillator();
      turbineOsc.type = 'sawtooth';
      turbineOsc.frequency.value = 82;
      const turbFilter = ctx.createBiquadFilter();
      turbFilter.type = 'lowpass';
      turbFilter.frequency.value = 340;
      turbineGain = ctx.createGain();
      turbineGain.gain.value = 0.0;
      turbineOsc.connect(turbFilter);
      turbFilter.connect(turbineGain);
      turbineGain.connect(masterGain);
      turbineOsc.start();

      // High-pitch compressor spool whine
      whineOsc = ctx.createOscillator();
      whineOsc.type = 'triangle';
      whineOsc.frequency.value = 460;
      whineGain = ctx.createGain();
      whineGain.gain.value = 0.0;
      whineOsc.connect(whineGain);
      whineGain.connect(masterGain);
      whineOsc.start();

      // Filtered broadband noise for jet exhaust & cockpit wind rush
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.06 * white) / 1.06;
        data[i] = lastOut * 2.8;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;
      jetFilter = ctx.createBiquadFilter();
      jetFilter.type = 'bandpass';
      jetFilter.frequency.value = 420;
      jetFilter.Q.value = 0.85;
      jetNoiseGain = ctx.createGain();
      jetNoiseGain.gain.value = 0.0;
      noiseSrc.connect(jetFilter);
      jetFilter.connect(jetNoiseGain);
      jetNoiseGain.connect(masterGain);
      noiseSrc.start();

      initialized = true;
    } catch {
      initialized = false;
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, ctx.currentTime, 0.04);
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function update(ac, playing, dt) {
    if (!initialized || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const active = playing && !ac.crashed;
    const rpm = clamp(ac.engineRpm, 0, 1.15);
    const spdNorm = clamp(ac.speed / 150, 0, 1.2);

    turbineOsc.frequency.setTargetAtTime(62 + rpm * 125, now, 0.06);
    turbineGain.gain.setTargetAtTime(active ? 0.07 + rpm * 0.14 : 0.0, now, 0.08);

    whineOsc.frequency.setTargetAtTime(380 + rpm * 740, now, 0.06);
    whineGain.gain.setTargetAtTime(active ? 0.015 + rpm * 0.038 : 0.0, now, 0.08);

    jetFilter.frequency.setTargetAtTime(280 + spdNorm * 650 + (ac.afterburner ? 380 : 0), now, 0.08);
    jetNoiseGain.gain.setTargetAtTime(
      active ? 0.04 + spdNorm * 0.14 + (ac.afterburner ? 0.18 : 0) : 0.0,
      now,
      0.08,
    );

    // Periodic cockpit stall warning beep
    if (active && ac.stallWarning) {
      stallBeepTimer -= dt;
      if (stallBeepTimer <= 0) {
        stallBeepTimer = 0.32;
        playTone(920, 0.11, 'square', 0.12);
      }
    } else {
      stallBeepTimer = 0;
    }
  }

  function playTone(freq, duration, type = 'sine', volume = 0.18, delay = 0) {
    if (!initialized || !ctx || muted) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playRingPass(combo = 1) {
    const base = 523.25 * Math.pow(1.06, Math.min(combo - 1, 10));
    playTone(base, 0.16, 'triangle', 0.22, 0.0);
    playTone(base * 1.25, 0.18, 'triangle', 0.20, 0.06);
    playTone(base * 1.5, 0.28, 'sine', 0.24, 0.12);
  }

  function playGearToggle() {
    playTone(190, 0.22, 'sawtooth', 0.09, 0.0);
    playTone(260, 0.10, 'triangle', 0.12, 0.18);
  }

  function playTouchdown(wire = 0) {
    playTone(140, 0.18, 'sawtooth', 0.18, 0.0);
    playTone(620, 0.09, 'triangle', 0.12, 0.02);
    if (wire > 0) {
      playTone(320, 0.24, 'square', 0.14, 0.06);
      playTone(480, 0.20, 'triangle', 0.16, 0.14);
    }
  }

  function playCrash() {
    if (!initialized || !ctx || muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.65);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  return {
    ensureStarted,
    toggleMute,
    setMuted,
    get muted() { return muted; },
    update,
    playRingPass,
    playGearToggle,
    playTouchdown,
    playCrash,
  };
}
