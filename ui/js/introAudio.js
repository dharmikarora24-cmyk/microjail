// introAudio.js: the intro's sound, synthesized with the Web Audio API.
// No audio files: every sound is built from oscillators and filtered noise,
// so it works offline. Browsers only allow sound after a click or key press,
// which is why the intro starts with "click to open".
//
//   floodlight()  heavy switch "clunk" plus mains hum
//   whoosh(d)     air rushing past a falling bar, for d seconds
//   clang(p)      steel hitting concrete: inharmonic metal partials, a thud,
//                 a concrete crunch and a sharp transient
//   dust()        soft gravel hiss after an impact
//   slam()        the final crossbar: deepest boom and longest ring
//   lightsOn()    the wall lights bank switching on

export function createIntroAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume();

  // Master chain: dry + synthetic reverb -> compressor -> speakers
  const master = ctx.createGain();
  master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  master.connect(comp).connect(ctx.destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(2.4, 2.6);
  const wet = ctx.createGain();
  wet.gain.value = 0.32;
  reverb.connect(wet).connect(master);

  const out = ctx.createGain(); // every voice goes here
  out.connect(master);
  out.connect(reverb);

  // A concrete cell block: long, dark, slightly uneven reverb tail.
  function impulse(seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  let noiseBuf = null;
  function noise() {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    return src;
  }

  function env(gainNode, t, peak, attack, decay) {
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(peak, t + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  function tone(type, f1, f2, t, dur, peak, dest = out) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    env(g, t, peak, 0.005, dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  function filtered(type, freq, q, t, dur, peak, attack = 0.004, freqTo = null) {
    const src = noise();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    env(g, t, peak, attack, dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random());
    src.stop(t + attack + dur + 0.1);
  }

  let hum = null;
  function startHum(t, level) {
    if (!hum) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 50;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      o.connect(lp).connect(g).connect(master);
      o.start(t);
      hum = { o, g };
    }
    hum.g.gain.cancelScheduledValues(t);
    hum.g.gain.setTargetAtTime(level, t, 0.05);
  }

  const now = () => ctx.currentTime + 0.01;

  return {
    floodlight() {
      const t = now();
      tone('sine', 90, 38, t, 0.18, 0.7);
      filtered('highpass', 2500, 0.7, t, 0.03, 0.5);
      filtered('bandpass', 900, 3, t + 0.01, 0.08, 0.25);
      startHum(t + 0.05, 0.035);
    },
    whoosh(dur) {
      const t = now();
      filtered('bandpass', 300, 1.2, t, dur, 0.12, dur * 0.85, 2400);
    },
    clang(power = 1) {
      const t = now();
      const f0 = (180 + Math.random() * 120) / Math.sqrt(power);
      const ratios = [1, 2.76, 5.4, 8.93, 13.34];
      const gains = [0.32, 0.2, 0.12, 0.07, 0.04];
      const decays = [1.7, 1.15, 0.75, 0.45, 0.3];
      ratios.forEach((r, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = f0 * r * (1 + (Math.random() - 0.5) * 0.012);
        env(g, t, gains[i] * power, 0.002, decays[i] * (0.8 + power * 0.3));
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 3);
      });
      tone('sine', 120, 42, t, 0.38, 0.9 * Math.min(1.3, power));      // body thud
      filtered('lowpass', 900, 0.8, t, 0.28, 0.5 * power);             // concrete crunch
      filtered('highpass', 3200, 0.7, t, 0.035, 0.45);                  // sharp transient
    },
    dust() {
      const t = now() + 0.05;
      filtered('bandpass', 3200, 0.6, t, 1.1, 0.05, 0.08);
    },
    slam() {
      const t = now();
      this.clang(1.6);
      tone('sine', 62, 26, t, 1.1, 1.0);
      filtered('lowpass', 140, 0.7, t, 1.4, 0.6, 0.01);
    },
    lightsOn() {
      const t = now();
      tone('sine', 75, 34, t, 0.22, 0.8);
      tone('sine', 75, 34, t + 0.09, 0.22, 0.6);
      filtered('highpass', 2200, 0.7, t, 0.03, 0.4);
      filtered('highpass', 2200, 0.7, t + 0.09, 0.03, 0.35);
      tone('triangle', 2400, 2300, t + 0.12, 0.25, 0.03);
      startHum(t + 0.1, 0.06);
    },
    stop(fade = 0.6) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0, t + fade);
      setTimeout(() => { try { ctx.close(); } catch { /* already closed */ } }, (fade + 0.3) * 1000);
    },
  };
}
