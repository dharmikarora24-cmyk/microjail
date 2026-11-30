// orbit.js: lightweight, damped orbit control for the detail cell.
// Drag to rotate, arrow keys when focused, double-click to reset. It drifts
// slowly on its own after a few seconds without input.

import { damp } from '../motion.js';

export class Orbit {
  constructor(el, { theta = 0.65, phi = 1.12, radius = 3.4, target = [0, 0.6, 0], minPhi = 0.35, maxPhi = 1.5 } = {}) {
    this.el = el;
    this.home = { theta, phi };
    this.theta = theta; this.phi = phi;
    this.tTheta = theta; this.tPhi = phi;
    this.radius = radius;
    this.target = target;
    this.minPhi = minPhi; this.maxPhi = maxPhi;
    this.idle = 0;
    this.drag = null;

    this.onDown = (e) => {
      if (e.button !== 0) return;
      this.drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
      this.idle = 0;
    };
    this.onMove = (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag = { x: e.clientX, y: e.clientY };
      this.tTheta -= dx * 0.009;
      this.tPhi = Math.min(this.maxPhi, Math.max(this.minPhi, this.tPhi - dy * 0.006));
      this.idle = 0;
    };
    this.onUp = (e) => { this.drag = null; try { el.releasePointerCapture(e.pointerId); } catch { /* not captured */ } };
    this.onKey = (e) => {
      const step = 0.18;
      if (e.key === 'ArrowLeft') this.tTheta += step;
      else if (e.key === 'ArrowRight') this.tTheta -= step;
      else if (e.key === 'ArrowUp') this.tPhi = Math.max(this.minPhi, this.tPhi - step * 0.6);
      else if (e.key === 'ArrowDown') this.tPhi = Math.min(this.maxPhi, this.tPhi + step * 0.6);
      else return;
      e.preventDefault();
      e.stopPropagation();
      this.idle = 0;
    };
    this.onDbl = () => { this.tTheta = this.home.theta; this.tPhi = this.home.phi; };

    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('keydown', this.onKey);
    el.addEventListener('dblclick', this.onDbl);
  }

  update(dt, camera, autoRotate = true) {
    this.idle += dt;
    if (autoRotate && this.idle > 4 && !this.drag) this.tTheta += dt * 0.12;
    this.theta = damp(this.theta, this.tTheta, 6, dt);
    this.phi = damp(this.phi, this.tPhi, 6, dt);
    const [tx, ty, tz] = this.target;
    const r = this.radius;
    camera.position.set(
      tx + r * Math.sin(this.phi) * Math.sin(this.theta),
      ty + r * Math.cos(this.phi),
      tz + r * Math.sin(this.phi) * Math.cos(this.theta),
    );
    camera.lookAt(tx, ty, tz);
  }

  dispose() {
    const el = this.el;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onUp);
    el.removeEventListener('keydown', this.onKey);
    el.removeEventListener('dblclick', this.onDbl);
  }
}
