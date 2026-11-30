// stage.js: ONE WebGL renderer for the whole app.
//
// Every 3D view on the page (the host panorama, each card's cell, the detail
// cell, the architecture scene) gets its own small 2D <canvas> placed inside
// its DOM element. Each frame the shared WebGL renderer draws a view into its
// own hidden canvas and copies the picture into that view's 2D canvas.
//
// Why: the pictures live inside the page, so they scroll, clip and stack with
// their cards exactly (no lag behind the cards when scrolling), while there is
// still only one WebGL context. One context keeps a weak VM GPU happy and
// avoids the browser's limit on WebGL contexts.

import * as THREE from '../../vendor/three/three.module.js';
import { onFrame } from '../motion.js';
import { TIERS, ORDER, FrameMonitor } from './quality.js';

export class Stage {
  /** Returns a Stage, or null if WebGL can't start (the app then uses 2D). */
  static create(tierName, { onTierChange, onLost } = {}) {
    try {
      return new Stage(tierName, onTierChange, onLost);
    } catch (err) {
      console.warn('[stage] WebGL unavailable, using 2D', err);
      return null;
    }
  }

  constructor(tierName, onTierChange, onLost) {
    this.tier = TIERS[tierName] || TIERS.medium;
    this.glCanvas = document.createElement('canvas'); // never added to the page
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.glCanvas, antialias: this.tier.antialias, alpha: true, premultipliedAlpha: true,
      powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tier.dpr));
    this.glW = 0;
    this.glH = 0;
    this.views = new Set();
    this.solo = null;       // when set, only this view renders (the intro)
    this.freezeUntil = 0;
    this.onTierChange = onTierChange;
    this.onLost = onLost;
    this.lost = false;
    this.auto = true;
    this.monitor = new FrameMonitor(() => this.stepDown());

    this.glCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      if (this.onLost) this.onLost();
    });

    this.stopLoop = onFrame((dt, t) => this.frame(dt, t));
  }

  setTier(name, auto = this.auto) {
    const next = TIERS[name];
    if (!next || next === this.tier) return;
    this.tier = next;
    this.auto = auto;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, next.dpr));
    this.glW = this.glH = 0; // force a resize at the new pixel ratio
    this.monitor.reset();
    for (const v of this.views) if (v.setTier) v.setTier(next);
    if (this.onTierChange) this.onTierChange(next.name);
  }

  stepDown() {
    if (!this.auto) return;
    const i = ORDER.indexOf(this.tier.name);
    if (i < ORDER.length - 1) this.setTier(ORDER[i + 1], true);
  }

  /** Brief pause of all 3D motion: the "hit-stop" before the kill moment. */
  hitStop(ms) { this.freezeUntil = performance.now() + ms; }

  /**
   * view = { el, scene, camera, clearColor?: THREE.Color, update?(dt, t), beforeRender?(w, h), setTier?(tier), dispose?() }
   * A 2D canvas is added inside view.el. Returns a function that removes and disposes the view.
   */
  add(view) {
    const canvas = document.createElement('canvas');
    canvas.className = 'view-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    view.el.prepend(canvas);
    view.canvas = canvas;
    view.ctx = canvas.getContext('2d');
    this.views.add(view);
    this.monitor.reset();
    return () => {
      this.views.delete(view);
      canvas.remove();
      if (view.dispose) view.dispose();
    };
  }

  /** Grow the hidden WebGL canvas when a view needs more room (never every frame). */
  ensureSize(w, h) {
    if (w <= this.glW && h <= this.glH) return;
    this.glW = Math.max(w, this.glW);
    this.glH = Math.max(h, this.glH);
    this.renderer.setSize(this.glW, this.glH, false);
  }

  frame(dt, t) {
    if (this.lost || document.hidden || !this.views.size) return;
    const sdt = performance.now() < this.freezeUntil ? 0 : dt;
    const r = this.renderer;
    const pr = r.getPixelRatio();
    const vw = window.innerWidth, vh = window.innerHeight;
    let rendered = 0;

    for (const v of this.views) {
      if (this.solo && v !== this.solo) continue;
      if (v.update) v.update(sdt, t);
      const rect = v.el.getBoundingClientRect();
      // Skip hidden views, and views scrolled out of sight once they have a first picture
      // (their canvas keeps the last frame, so printing and screenshots still show something).
      if (rect.width < 2 || rect.height < 2) continue;
      const offscreen = rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw;
      if (offscreen && v.drawn) continue;

      const w = Math.round(rect.width), h = Math.round(rect.height);
      const pw = Math.max(1, Math.floor(w * pr)), ph = Math.max(1, Math.floor(h * pr));
      this.ensureSize(w, h);

      const cam = v.camera;
      if (v.beforeRender) v.beforeRender(w, h);
      else if (Math.abs(cam.aspect - w / h) > 1e-3) { cam.aspect = w / h; cam.updateProjectionMatrix(); }

      // Draw into the bottom-left corner of the hidden WebGL canvas...
      r.setScissorTest(true);
      r.setViewport(0, 0, pw / pr, ph / pr);
      r.setScissor(0, 0, pw / pr, ph / pr);
      if (v.clearColor) r.setClearColor(v.clearColor, 1); else r.setClearColor(0x000000, 0);
      r.clear();
      r.render(v.scene, cam);

      // ...then copy that corner into the view's own canvas, inside the page.
      if (v.canvas.width !== pw || v.canvas.height !== ph) { v.canvas.width = pw; v.canvas.height = ph; }
      v.ctx.clearRect(0, 0, pw, ph);
      v.ctx.drawImage(this.glCanvas, 0, this.glCanvas.height - ph, pw, ph, 0, 0, pw, ph);
      v.drawn = true;
      rendered++;
    }
    if (rendered) this.monitor.sample(dt);
  }

  dispose() {
    this.stopLoop();
    for (const v of [...this.views]) { if (v.canvas) v.canvas.remove(); if (v.dispose) v.dispose(); }
    this.views.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
