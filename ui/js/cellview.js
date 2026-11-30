// cellview.js: one interface for a jail's cell, whether it is drawn in 3D
// (WebGL available) or as the CSS fallback (no WebGL, or the "2D" setting).
// Views never need to know which one they got.

import { el } from './dom.js';
import { band } from './format.js';
import { reducedMotion } from './motion.js';

/* ---------- 2D fallback: still a cell, just drawn with CSS ---------- */
function createCell2D(host) {
  const liquid = el('div', { class: 'c2-liquid' });
  const peak = el('div', { class: 'c2-peak' });
  const flash = el('div', { class: 'c2-flash' });
  const root = el('div', { class: 'cell2d', 'aria-hidden': 'true' },
    el('div', { class: 'c2-box' }, liquid, peak, el('div', { class: 'c2-ring' }), el('div', { class: 'c2-core' }), flash));
  host.append(root);
  return {
    setData(j) {
      root.dataset.status = j.status;
      root.dataset.band = j.status === 'killed' ? 'kill' : band(j.memRatio);
      liquid.style.setProperty('height', `${Math.min(100, j.memRatio * 100).toFixed(1)}%`);
      peak.style.setProperty('bottom', `${Math.min(100, j.peakRatio * 100).toFixed(1)}%`);
      root.style.setProperty('--spin', `${(6 / (0.3 + Math.min(j.cpuRatio, 1.2) * 2.5)).toFixed(2)}s`);
    },
    kill() {
      root.classList.remove('boom');
      void root.offsetWidth; // restart the animation
      root.classList.add('boom');
    },
    throttle() {},
    pidsMax() {},
    materialize() {},
    dissolve(done) { setTimeout(done, 300); },
    highlight() {},
    destroy() { root.remove(); },
  };
}

/* ---------- 3D: delegates to the shared stage ---------- */
async function three() {
  return import('./three/scenes.js');
}

/**
 * @param ctx   app context ({ stage })
 * @param host  the element the view fills (.view)
 * @param jail  validated jail
 * @param kind  'card' | 'detail'
 */
export async function createCellView(ctx, host, jail, kind = 'card', opts = {}) {
  if (!ctx.stage) return createCell2D(host);
  try {
    const mod = await three();
    const made = kind === 'detail'
      ? mod.createDetailScene(ctx.stage, host, jail, opts)
      : mod.createCardScene(ctx.stage, host, jail);
    const { cell, remove } = made;
    return {
      setData: (j) => cell.setData(j),
      kill: () => {
        if (reducedMotion()) { cell.status = 'killed'; cell.dead = 1; cell.coreT = 0; return; }
        cell.kill();
      },
      throttle: () => { if (!reducedMotion()) cell.throttle(); },
      pidsMax: () => { if (!reducedMotion()) cell.pidsMax(); },
      materialize: () => { if (!reducedMotion()) cell.materialize(); },
      dissolve: (done) => { if (reducedMotion()) done(); else cell.dissolve(done); },
      highlight: (i) => cell.highlight(i),
      destroy: () => remove(),
      settle: () => { cell.spawn = 99; cell.build = [1, 1, 1, 1]; cell.core = cell.status === 'killed' ? 0 : 1; },
    };
  } catch (err) {
    console.warn('[cellview] 3D failed, using 2D', err);
    return createCell2D(host);
  }
}
