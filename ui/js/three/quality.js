// quality.js: picks how much 3D work the computer can handle.
// Inside a VirtualBox VM the GPU is often virtual or pure software
// ("llvmpipe"), so the start tier is chosen from evidence and then adjusted
// from measured frame times.

export const TIERS = {
  high:   { name: 'high',   dpr: 2,   shards: 900, glow: true,  seg: 28, antialias: true },
  medium: { name: 'medium', dpr: 1.5, shards: 480, glow: true,  seg: 16, antialias: true },
  low:    { name: 'low',    dpr: 1,   shards: 220, glow: false, seg: 8,  antialias: false },
};
export const ORDER = ['high', 'medium', 'low'];

/** Ask the GPU what it is, without keeping a context alive. */
export function probe() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl) return { ok: false, renderer: 'no WebGL2' };
    let renderer = String(gl.getParameter(gl.RENDERER) || '');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || renderer);
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return { ok: true, renderer };
  } catch (err) {
    return { ok: false, renderer: String(err && err.message) };
  }
}

export function tierFor(renderer) {
  const r = renderer.toLowerCase();
  if (/llvmpipe|softpipe|swiftshader|software|swrast|basic render|microsoft basic/.test(r)) return 'low';
  if (/svga|vmware|virtualbox|vbox|virgl|parallels|qxl/.test(r)) return 'medium';
  return 'high';
}

/**
 * Watches frame times. If the average stays above the budget for a few
 * seconds, it asks for a lower tier. It ignores the first second after a
 * reset (shader compilation causes one-off spikes).
 */
export class FrameMonitor {
  constructor(onSlow) {
    this.onSlow = onSlow;
    this.reset();
  }
  reset() {
    this.samples = [];
    this.warmup = 1.2;
    this.slowWindows = 0;
  }
  sample(dt) {
    if (this.warmup > 0) { this.warmup -= dt; return; }
    this.samples.push(dt);
    if (this.samples.length < 60) return;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples.length = 0;
    this.lastAvg = avg;
    if (avg > 0.024) this.slowWindows += 1; else this.slowWindows = Math.max(0, this.slowWindows - 1);
    if (this.slowWindows >= 3) { this.slowWindows = 0; this.warmup = 2; this.onSlow(avg); }
  }
}
