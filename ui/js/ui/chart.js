// chart.js: a small, dependency-free line chart for the last 60 seconds
// (brief S1). Drawn on a canvas, sized for the device's pixel ratio. New
// points slide in over the 2-second poll so the line flows instead of jumping.

import { colors, onTheme, bandColor } from '../palette.js';
import { onFrame, reducedMotion } from '../motion.js';
import { band } from '../format.js';

export class LineChart {
  /**
   * @param canvas
   * @param opts { max(): number, limit(): number|null, format(v): string, slots: 30 }
   */
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.opts = { slots: 30, ...opts };
    this.values = [];
    this.peaks = [];
    this.lastPush = 0;
    this.c = colors();
    this.offTheme = onTheme((c) => { this.c = c; this.draw(); });
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(canvas);
    this.stop = onFrame(() => {
      if (performance.now() - this.lastPush < 2100) this.draw();
    });
  }

  setData(values, peaks = null) {
    const changed = values.length !== this.values.length || values[values.length - 1] !== this.values[this.values.length - 1];
    this.values = values.slice();
    this.peaks = peaks ? peaks.slice() : [];
    if (changed) this.lastPush = performance.now();
    this.draw();
  }

  draw() {
    const cv = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const c = this.c;
    const padL = 44, padR = 10, padT = 10, padB = 22;
    const pw = w - padL - padR, ph = h - padT - padB;
    const max = Math.max(this.opts.max(), 1e-9);
    const y = (v) => padT + ph - Math.min(1.08, v / max) * ph;
    const slots = this.opts.slots;
    const step = pw / (slots - 1);

    // Grid + axis labels
    g.font = '12px "Plex Sans", system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.lineWidth = 1;
    const ticks = this.opts.ticks ? this.opts.ticks() : [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
    ticks.forEach((v, i) => {
      const yy = Math.round(y(v)) + 0.5;
      g.strokeStyle = c.hairline;
      g.globalAlpha = i === 0 ? 1 : 0.6;
      g.beginPath(); g.moveTo(padL, yy); g.lineTo(w - padR, yy); g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = c.inkDim;
      g.textAlign = 'right';
      g.fillText(this.opts.format(v), padL - 8, yy);
    });
    g.textAlign = 'left';
    g.fillStyle = c.inkDim;
    g.fillText('60 s ago', padL, h - 8);
    g.textAlign = 'right';
    g.fillText('now', w - padR, h - 8);

    // Limit line
    const limit = this.opts.limit ? this.opts.limit() : null;
    if (limit != null) {
      const ly = Math.round(y(limit)) + 0.5;
      g.strokeStyle = c.kill;
      g.setLineDash([6, 5]);
      g.beginPath(); g.moveTo(padL, ly); g.lineTo(w - padR, ly); g.stroke();
      g.setLineDash([]);
      g.fillStyle = c.kill;
      g.textAlign = 'right';
      g.fillText('limit', w - padR - 2, ly - 9);
    }

    const vals = this.values;
    if (!vals.length) {
      g.fillStyle = c.inkDim;
      g.textAlign = 'center';
      g.fillText('Collecting data…', padL + pw / 2, padT + ph / 2);
      return;
    }

    // New points slide in from the right over the poll interval.
    const t = reducedMotion() ? 1 : Math.min(1, (performance.now() - this.lastPush) / 1800);
    const ease = 1 - Math.pow(1 - t, 3);
    const shift = (1 - ease) * step;
    const n = vals.length;
    const xAt = (i) => padL + pw - (n - 1 - i) * step + shift;

    g.save();
    g.beginPath();
    g.rect(padL, 0, pw, h);
    g.clip();

    // Peak (memory only)
    if (this.peaks.length === n) {
      g.strokeStyle = c.ink;
      g.globalAlpha = 0.45;
      g.setLineDash([3, 4]);
      g.beginPath();
      this.peaks.forEach((v, i) => (i ? g.lineTo(xAt(i), y(v)) : g.moveTo(xAt(i), y(v))));
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    }

    const latest = vals[n - 1];
    const col = bandColor(band(limit ? latest / limit : 0), c);
    // Area
    const grad = g.createLinearGradient(0, padT, 0, padT + ph);
    grad.addColorStop(0, col + '55');
    grad.addColorStop(1, col + '00');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(xAt(0), padT + ph);
    vals.forEach((v, i) => g.lineTo(xAt(i), y(v)));
    g.lineTo(xAt(n - 1), padT + ph);
    g.closePath();
    g.fill();
    // Line (smoothed with midpoints)
    g.strokeStyle = col;
    g.lineWidth = 2.25;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(xAt(0), y(vals[0]));
    for (let i = 1; i < n; i++) {
      const xm = (xAt(i - 1) + xAt(i)) / 2;
      g.bezierCurveTo(xm, y(vals[i - 1]), xm, y(vals[i]), xAt(i), y(vals[i]));
    }
    g.stroke();
    // Head dot
    g.fillStyle = col;
    g.beginPath();
    g.arc(xAt(n - 1), y(latest), 4, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  destroy() {
    this.stop();
    this.ro.disconnect();
    this.offTheme();
  }
}
