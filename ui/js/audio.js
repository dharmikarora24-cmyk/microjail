// audio.js: optional sound (brief N1). Everything is synthesized with the
// Web Audio API, so there are no audio files to load. Sound is off by default.
// Browsers only allow audio after a click, which the sound toggle provides.

let ctx = null;
let enabled = false;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function setEnabled(on) {
  enabled = !!on;
  if (enabled) ensure();
}
export const isEnabled = () => enabled;

function tone({ type = 'sine', from, to, start = 0, dur, gain = 0.2 }) {
  const a = ensure();
  if (!a) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function noise(dur, gain) {
  const a = ensure();
  if (!a) return;
  const buffer = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3);
  const src = a.createBufferSource();
  const g = a.createGain();
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 1400;
  g.gain.value = gain;
  src.buffer = buffer;
  src.connect(f).connect(g).connect(a.destination);
  src.start();
}

/** The kernel just killed a jail: a low thud, a glass crack and a falling tone. */
export function kill() {
  if (!enabled) return;
  tone({ type: 'sine', from: 120, to: 38, dur: 0.55, gain: 0.5 });
  noise(0.35, 0.35);
  tone({ type: 'triangle', from: 880, to: 110, start: 0.12, dur: 0.9, gain: 0.12 });
}

/** A jail crossed 90% of its memory limit. */
export function alarm() {
  if (!enabled) return;
  tone({ type: 'square', from: 660, to: 640, dur: 0.12, gain: 0.05 });
  tone({ type: 'square', from: 660, to: 640, start: 0.18, dur: 0.12, gain: 0.05 });
}

export function click() {
  if (!enabled) return;
  tone({ type: 'sine', from: 900, to: 600, dur: 0.06, gain: 0.06 });
}
