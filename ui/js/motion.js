// motion.js: one shared animation clock for the whole app (DOM and 3D),
// plus small helpers. No animation library is used.

const tasks = new Set();
let last = 0;
let running = false;

function loop(now) {
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); // clamp so a stall doesn't teleport things
  last = now;
  for (const task of tasks) {
    try { task(dt, now / 1000); } catch (err) { console.error('[motion] frame task failed', err); tasks.delete(task); }
  }
  if (tasks.size) requestAnimationFrame(loop);
  else { running = false; last = 0; }
}

/** Run fn(dt, time) every frame until the returned function is called. */
export function onFrame(fn) {
  tasks.add(fn);
  if (!running) { running = true; requestAnimationFrame(loop); }
  return () => tasks.delete(fn);
}

const reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = () => !!(reduceQuery && reduceQuery.matches);
export function onReducedMotionChange(fn) {
  if (reduceQuery && reduceQuery.addEventListener) reduceQuery.addEventListener('change', fn);
}

/** Frame-rate independent smoothing toward a target (exponential decay). */
export const damp = (current, target, speed, dt) => current + (target - current) * (1 - Math.exp(-speed * dt));

export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const clamp01 = (t) => Math.min(1, Math.max(0, t));

/**
 * A number on screen that glides to new values instead of jumping.
 * The final value is always exact; only the in-between frames are interpolated.
 */
export class AnimatedNumber {
  constructor(node, format) {
    this.node = node;
    this.format = format;
    this.value = null;
    this.target = 0;
    this.stop = null;
  }
  set(target) {
    this.target = target;
    if (this.value == null || reducedMotion() || document.hidden) {
      this.value = target;
      this.render();
      return;
    }
    if (!this.stop) {
      this.stop = onFrame((dt) => {
        this.value = damp(this.value, this.target, 7, dt);
        if (Math.abs(this.value - this.target) < Math.max(0.0005 * Math.abs(this.target), 0.0005)) {
          this.value = this.target;
          this.stop();
          this.stop = null;
        }
        this.render();
      });
    }
  }
  render() {
    const text = this.format(this.value);
    if (this.node.textContent !== text) this.node.textContent = text;
  }
  destroy() { if (this.stop) this.stop(); this.stop = null; }
}
