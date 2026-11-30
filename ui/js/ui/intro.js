// intro.js: the opening sequence, shown every time the site is opened (a page load;
// moving between pages inside the app does not replay it).
//
//   gate     "Click or press any key to open MicroJail" (the click also allows sound)
//   drop     floodlight, rail, seven bars, crossbar, dust, then the wall lights
//            reveal MICROJAIL and the glass cell builds itself
//   outro    the camera pulls back and the dashboard fades in underneath
//
// Esc skips at any point; I or the header's Intro button replays it; ?intro=off turns it off.
// If the system asks for reduced motion, a calm version plays: no shaking, less dust.
// Without WebGL a lighter CSS version plays with the same timing and sound.

import { el } from '../dom.js';
import { reducedMotion } from '../motion.js';
import { createIntroAudio } from '../introAudio.js';

const SEEN_KEY = 'microjail-intro-seen';
const FONT_FAMILY = 'MJ Stencil';
// Resolved from this file's location, so it works wherever the app folder is served from.
const FONT_URL = new URL('../../fonts/big-shoulders-stencil-display-latin-900-normal.woff2', import.meta.url).href;
const PULLBACK_AT = 4.4;  // seconds after the click
const FADE_MS = 900;

let running = null;

function markSeen() { try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* fine */ } }

async function loadFont() {
  if (!window.FontFace || !document.fonts) return;
  try {
    const face = new FontFace(FONT_FAMILY, `url(${FONT_URL})`, { weight: '900' });
    await Promise.race([face.load(), new Promise((_, rej) => setTimeout(() => rej(new Error('font timeout')), 2500))]);
    document.fonts.add(face);
  } catch (err) {
    console.warn('[intro] stencil font not loaded, using fallback', err);
  }
}

export function introRunning() { return !!running; }

/**
 * Show the intro if it should play. Resolves when it is gone.
 * @param ctx   app context ({ stage })
 * @param force replay even if already seen this session
 */
export async function maybeShowIntro(ctx, { force = false } = {}) {
  if (running) return;
  let off = false;
  try { off = new URLSearchParams(location.search).get('intro') === 'off'; } catch { /* ignore */ }
  if (!force && off) return;
  const calm = reducedMotion();

  await loadFont();

  const view = el('div', { class: 'view intro-view', 'aria-hidden': 'true' });
  const cta = el('p', { class: 'intro-cta', text: 'Preparing\u2026' });
  const hint = el('p', { class: 'intro-hint', text: 'Sound on. Press Esc to skip.' });
  const gate = el('div', { class: 'intro-gate' }, cta, hint);
  const skipBtn = el('button', { class: 'intro-skip', type: 'button', text: 'Skip intro' });
  const root = el('div', { class: 'intro', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'MicroJail intro', tabindex: '-1' }, view, gate, skipBtn);
  document.body.append(root);
  document.documentElement.classList.add('intro-open');
  root.focus({ preventScroll: true });

  let scene = null;
  let css2d = null;
  let audio = null;
  let finished = false;
  let started = false;
  let timer = null;

  if (ctx.stage) {
    try {
      const { createIntroScene } = await import('../three/intro3d.js');
      scene = createIntroScene(ctx.stage, view, { audio: null, fontFamily: FONT_FAMILY, calm });
      ctx.stage.solo = scene.view; // only the intro renders while it plays
    } catch (err) {
      console.warn('[intro] 3D intro failed, using CSS version', err);
      scene = null;
    }
  }
  if (!scene) css2d = buildCss2d(view);
  if (scene) await Promise.race([scene.warmUp(), new Promise((r) => setTimeout(r, 4000))]);
  cta.textContent = 'Click anywhere or press any key to open MicroJail';
  root.classList.add('ready');

  return new Promise((resolve) => {
    running = { resolve };

    function cleanup() {
      document.removeEventListener('keydown', onKey, true);
      root.removeEventListener('pointerdown', onPointer);
      clearInterval(timer);
      if (scene) scene.remove();
      if (ctx.stage && ctx.stage.solo === (scene && scene.view)) ctx.stage.solo = null;
      root.remove();
      document.documentElement.classList.remove('intro-open');
      markSeen();
      running = null;
      const main = document.getElementById('main');
      if (main) main.focus({ preventScroll: true });
      resolve();
    }

    function finish(fast = false) {
      if (finished) return;
      finished = true;
      if (ctx.stage) ctx.stage.solo = null; // let the dashboard render under the fading intro
      if (audio) audio.stop(fast ? 0.3 : 1.2);
      root.classList.add('leaving');
      root.style.setProperty('--intro-fade', `${fast ? 300 : FADE_MS}ms`);
      setTimeout(cleanup, fast ? 320 : FADE_MS + 40);
    }

    function start() {
      if (started) return;
      started = true;
      audio = createIntroAudio(); // created inside the click: browsers allow sound now
      root.classList.add('started');
      if (scene) {
        // The scene was built before the click; hand it the audio now.
        scene.audioRef = audio;
        patchAudio(scene, audio);
        scene.start();
        const t0 = performance.now();
        timer = setInterval(() => {
          const s = (performance.now() - t0) / 1000;
          if (s >= PULLBACK_AT) {
            scene.setOutro(Math.min(1, (s - PULLBACK_AT) / 1.1));
            if (s >= PULLBACK_AT + 0.35) finish();
          }
        }, 30);
      } else {
        css2d.play(audio, () => finish());
      }
    }

    function onPointer(e) {
      if (e.target === skipBtn || !root.classList.contains('ready')) return;
      start();
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(true); return; }
      if (!started && root.classList.contains('ready') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); start(); return; }
      e.stopPropagation(); // keep app shortcuts quiet while the intro plays
    }
    skipBtn.addEventListener('click', () => finish(true));
    root.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
  });
}

/** The 3D scene was created before the click, so wire the audio into it afterwards. */
function patchAudio(scene, audio) {
  if (scene.setAudio) scene.setAudio(audio);
}

/* ---------- CSS version (no WebGL): same story, flat drawing ---------- */
function buildCss2d(view) {
  const bars = [0, 1, 2, 3, 4, 5, 6].map((i) => el('i', { class: 'i2-bar', style: { '--x': `${i * 16.66}%` } }));
  const rail = el('i', { class: 'i2-rail' });
  const cross = el('i', { class: 'i2-cross' });
  const word = el('div', { class: 'i2-word', text: 'MICROJAIL' });
  const gateEl = el('div', { class: 'i2-gate' }, rail, ...bars, cross);
  const slab = el('div', { class: 'i2-slab' });
  const stageEl = el('div', { class: 'i2' }, el('div', { class: 'i2-wall' }, word), gateEl, slab);
  view.append(stageEl);

  function puff(xPercent) {
    const p = el('i', { class: 'i2-dust', style: { left: `calc(${xPercent}% - 60px)` } });
    gateEl.append(p);
    setTimeout(() => p.remove(), 1600);
  }
  function hit(audio, power, kind) {
    stageEl.classList.remove('shake');
    void stageEl.offsetWidth;
    stageEl.classList.add('shake');
    if (audio) { if (kind === 'cross') audio.slam(); else audio.clang(power); audio.dust(); }
  }

  return {
    play(audio, done) {
      if (audio) audio.floodlight();
      stageEl.classList.add('lit');
      const drop = (node, delay, power, kind, xs) => setTimeout(() => {
        if (audio) audio.whoosh(0.45);
        node.classList.add('down');
        setTimeout(() => { hit(audio, power, kind); xs.forEach(puff); }, 450);
      }, delay);
      drop(rail, 550, 0.9, 'rail', [10, 50, 90]);
      [3, 2, 4, 1, 5, 0, 6].forEach((i, k) => drop(bars[i], 1000 + k * 150, 0.75, 'bar', [i * 16.66]));
      drop(cross, 2350, 1.4, 'cross', [15, 50, 85]);
      setTimeout(() => { if (audio) audio.lightsOn(); stageEl.classList.add('wall-lit'); }, 3050);
      setTimeout(done, 4600);
    },
  };
}
