// card.js: one jail card (brief M1, M2, M4). Built once, then updated in
// place: only text that changed is touched, so live refreshes never flicker.

import { el, svg, icon, setText, setAttr } from '../dom.js';
import { mb, mbRound, pct, uptime, band, STATUS_LABEL, programName, statePhrase } from '../format.js';
import { AnimatedNumber, reducedMotion } from '../motion.js';
import { createCellView } from '../cellview.js';

const STATUS_ICON = { running: 'dot', exited: 'pause', killed: 'x', unknown: 'dot' };

export function statusBadge(status) {
  const b = el('span', { class: 'badge', dataset: { status } }, icon(STATUS_ICON[status] || 'dot'), el('span', { text: STATUS_LABEL[status] || 'Unknown' }));
  return b;
}
export function updateBadge(b, status) {
  if (b.dataset.status === status) return;
  b.dataset.status = status;
  b.replaceChildren(icon(STATUS_ICON[status] || 'dot'), el('span', { text: STATUS_LABEL[status] || 'Unknown' }));
}

/** Half-circle CPU gauge with a tick at the limit. Scale: 0-100% of one core. */
export function createGauge() {
  const R = 24, C = Math.PI * R;
  const fill = svg('path', { class: 'g-fill', d: `M4 30 A${R} ${R} 0 0 1 52 30`, 'stroke-width': 6, fill: 'none', 'stroke-linecap': 'round', 'stroke-dasharray': `${C} ${C}`, 'stroke-dashoffset': C });
  const limit = svg('line', { class: 'g-limit', x1: 28, y1: 2, x2: 28, y2: 10, 'stroke-width': 2, 'stroke-linecap': 'round' });
  const node = svg('svg', { viewBox: '0 0 56 34', 'aria-hidden': 'true' },
    svg('path', { class: 'g-track', d: `M4 30 A${R} ${R} 0 0 1 52 30`, 'stroke-width': 6, fill: 'none', 'stroke-linecap': 'round' }), fill, limit);
  return {
    node,
    set(cpuPercent, limitPercent) {
      const frac = Math.min(1, cpuPercent / 100);
      fill.style.setProperty('stroke-dashoffset', String(C * (1 - frac)));
      const a = Math.PI * (1 - Math.min(1, limitPercent / 100));
      const cx = 28 + Math.cos(a) * R, cy = 30 - Math.sin(a) * R;
      const ox = 28 + Math.cos(a) * (R + 6), oy = 30 - Math.sin(a) * (R + 6);
      const ix = 28 + Math.cos(a) * (R - 6), iy = 30 - Math.sin(a) * (R - 6);
      limit.setAttribute('x1', ix.toFixed(2)); limit.setAttribute('y1', iy.toFixed(2));
      limit.setAttribute('x2', ox.toFixed(2)); limit.setAttribute('y2', oy.toFixed(2));
      void cx; void cy;
    },
  };
}

export function createPids(limit = 64) {
  const n = Math.min(128, Math.max(1, limit));
  const cells = Array.from({ length: n }, () => el('i'));
  const node = el('div', { class: 'pids', 'aria-hidden': 'true' }, cells);
  let lit = -1;
  return {
    node,
    set(used) {
      const k = Math.min(n, used);
      if (k === lit) return;
      lit = k;
      cells.forEach((c, i) => c.classList.toggle('on', i < k));
    },
    flash() {
      node.classList.remove('flash');
      void node.offsetWidth;
      node.classList.add('flash');
    },
  };
}

export function createMemoryMeter() {
  const val = el('span', { class: 'num meter-val' });
  const unit = el('small', { text: '/ 256 MB' });
  const fill = el('div', { class: 'bar-fill' });
  const peak = el('div', { class: 'bar-peak', title: 'Peak memory' });
  const ticks = el('div', { class: 'bar-ticks' }, el('i', { style: { left: '70%' } }), el('i', { style: { left: '90%' } }));
  const bar = el('div', { class: 'bar', role: 'meter', 'aria-label': 'Memory used', 'aria-valuemin': 0 }, fill, ticks, peak);
  const node = el('div', { class: 'meter' }, el('div', { class: 'meter-top' }, el('span', { class: 'meter-label', text: 'Memory' }), el('span', {}, val, unit)), bar);
  const num = new AnimatedNumber(val, (v) => mb(v));
  return {
    node,
    set(j) {
      num.set(j.usage.memory_bytes);
      setText(unit, `/ ${j.limitKnown.memory ? mbRound(j.limits.memory_bytes) : '?'} MB`);
      const b = j.status === 'killed' ? 'kill' : band(j.memRatio);
      setAttr(bar, 'data-band', b);
      fill.style.setProperty('width', `${Math.min(100, j.memRatio * 100).toFixed(2)}%`);
      fill.style.setProperty('transition', reducedMotion() ? 'none' : 'width 1.6s cubic-bezier(.2,.8,.2,1), background .48s');
      peak.style.setProperty('left', `calc(${Math.min(100, j.peakRatio * 100).toFixed(2)}% - 1px)`);
      peak.style.setProperty('transition', reducedMotion() ? 'none' : 'left 1.6s cubic-bezier(.2,.8,.2,1)');
      peak.hidden = j.peakRatio <= 0.002;
      setAttr(bar, 'aria-valuemax', Math.round(j.effective.memory_bytes / 1048576));
      setAttr(bar, 'aria-valuenow', Math.round(j.usage.memory_bytes / 1048576));
      setAttr(bar, 'aria-valuetext', `${mb(j.usage.memory_bytes)} of ${mbRound(j.effective.memory_bytes)} megabytes, peak ${mb(j.usage.memory_peak_bytes)}`);
    },
    destroy() { num.destroy(); },
  };
}

export class JailCard {
  constructor(ctx, jail, { initial = false } = {}) {
    this.ctx = ctx;
    this.jail = jail;
    this.cv = null;

    this.prog = el('span', { class: 'card-prog', text: programName(jail.command) });
    this.id = el('span', { class: 'card-id', text: jail.id });
    this.phrase = el('span', { class: 'card-phrase', text: statePhrase(jail) });
    this.badge = statusBadge(jail.status);
    this.cmd = el('div', { class: 'card-cmd', text: jail.command, title: jail.command });
    this.view = el('div', { class: 'view' });
    this.bannerTitle = el('strong', { text: 'Killed by kernel: memory limit' });
    this.bannerSub = el('span', { text: '' });
    this.banner = el('div', { class: 'kill-banner', role: 'alert', hidden: true }, this.bannerTitle, this.bannerSub);
    this.viewBox = el('div', { class: 'view-box' }, this.view, this.banner);

    this.mem = createMemoryMeter();
    this.gauge = createGauge();
    this.cpuVal = el('span', { class: 'num meter-val' });
    this.cpuNum = new AnimatedNumber(this.cpuVal, (v) => pct(v));
    this.cpuUnit = el('small', { text: '% of 50%' });
    this.throttleTag = el('span', { class: 'throttle-tag', text: 'Throttled' });
    this.gaugeWrap = el('div', { class: 'gauge' }, this.gauge.node, el('div', {}, el('div', { class: 'meter-label' }, 'CPU ', this.throttleTag), el('div', {}, this.cpuVal, this.cpuUnit)));
    this.pids = createPids(jail.effective.pids);
    this.pidVal = el('span', { class: 'num meter-val' });
    this.pidUnit = el('small', { text: '/ 64' });
    const pidMeter = el('div', { class: 'meter' }, el('div', { class: 'meter-top' }, el('span', { class: 'meter-label', text: 'Processes' }), el('span', {}, this.pidVal, this.pidUnit)), this.pids.node);

    this.uptime = el('b', { text: '0s' });
    this.ip = el('b', { class: 'mono', text: '' });

    this.root = el('a', { class: 'card', href: `#/jail/${encodeURIComponent(jail.id)}`, 'aria-label': `Jail ${jail.id}, ${programName(jail.command)}, open details`, dataset: { id: jail.id } },
      el('div', { class: 'card-head' },
        el('div', { class: 'card-title' }, this.prog, this.badge),
        el('div', { class: 'card-sub' }, 'Jail ', this.id, ': ', this.phrase),
        this.cmd),
      this.viewBox,
      el('div', { class: 'card-body' },
        this.mem.node,
        el('div', { class: 'meters-row' }, this.gaugeWrap, pidMeter),
        el('div', { class: 'card-foot' }, el('span', {}, 'Uptime ', this.uptime), el('span', {}, 'IP ', this.ip))));
    if (!initial && !reducedMotion()) {
      this.root.classList.add('entering');
      this.root.addEventListener('animationend', () => this.root.classList.remove('entering'), { once: true });
    }

    createCellView(ctx, this.view, jail, 'card').then((cv) => {
      if (this.destroyed) { cv.destroy(); return; }
      this.cv = cv;
      cv.setData(this.jail);
      if (initial || reducedMotion()) { if (cv.settle) cv.settle(); }
      else cv.materialize();
    });
    this.update(jail);
  }

  update(j) {
    this.jail = j;
    this.receivedAt = Date.now();
    setText(this.cmd, j.command);
    setText(this.prog, programName(j.command));
    setText(this.phrase, statePhrase(j));
    setAttr(this.cmd, 'title', j.command);
    updateBadge(this.badge, j.status);
    this.root.dataset.status = j.status;
    this.root.dataset.band = j.status === 'running' ? band(j.memRatio) : 'ok';
    this.mem.set(j);
    this.cpuNum.set(j.usage.cpu_percent);
    setText(this.cpuUnit, `% of ${j.limitKnown.cpu ? pct(j.limits.cpu_percent) : '?'}%`);
    this.gauge.set(j.usage.cpu_percent, j.effective.cpu_percent);
    setAttr(this.gaugeWrap, 'data-band', band(j.cpuRatio > 0.98 ? 0.75 : 0)); // at the CPU limit = amber: the kernel is holding it back
    setText(this.pidVal, String(j.usage.pids));
    setText(this.pidUnit, `/ ${j.limitKnown.pids ? j.limits.pids : '?'}`);
    this.pids.set(j.usage.pids);
    setAttr(this.pids.node, 'data-band', j.pidRatio >= 1 ? 'warn' : 'ok');
    setText(this.ip, j.ip || 'no network');
    this.tickUptime();
    this.renderBanner(false);
    if (this.cv) this.cv.setData(j);
  }

  tickUptime() {
    const j = this.jail;
    const extra = j.status === 'running' ? (Date.now() - this.receivedAt) / 1000 : 0;
    setText(this.uptime, uptime(j.uptime_sec + Math.min(extra, 2.5)));
  }

  renderBanner(slam) {
    const j = this.jail;
    const show = j.events.oom_kill > 0;
    this.banner.hidden = !show;
    if (!show) return;
    const times = j.events.oom_kill > 1 ? ` ×${j.events.oom_kill}` : '';
    setText(this.bannerTitle, `Killed by kernel: memory limit${times}`);
    setText(this.bannerSub, `Peak ${mb(j.usage.memory_peak_bytes)} MB of ${mbRound(j.effective.memory_bytes)} MB allowed`);
    if (slam && !reducedMotion()) {
      this.banner.classList.remove('slam');
      void this.banner.offsetWidth;
      this.banner.classList.add('slam');
    }
  }

  /** The kernel just killed this jail. */
  kill() {
    if (this.cv) this.cv.kill();
    const delay = reducedMotion() ? 0 : 400;
    setTimeout(() => {
      this.renderBanner(true);
      if (!reducedMotion()) {
        this.root.classList.remove('shake');
        void this.root.offsetWidth;
        this.root.classList.add('shake');
      }
    }, delay);
  }

  throttle() {
    if (this.cv) this.cv.throttle();
    this.throttleTag.classList.add('on');
    clearTimeout(this.tt);
    this.tt = setTimeout(() => this.throttleTag.classList.remove('on'), 2200);
  }

  pidsMax() {
    if (this.cv) this.cv.pidsMax();
    if (!reducedMotion()) this.pids.flash();
  }

  leave(done) {
    if (reducedMotion()) { done(); return; }
    this.root.classList.add('leaving');
    if (this.cv) this.cv.dissolve(() => {}); else void 0;
    setTimeout(done, 700);
  }

  destroy() {
    this.destroyed = true;
    if (this.cv) this.cv.destroy();
    this.mem.destroy();
    this.cpuNum.destroy();
    clearTimeout(this.tt);
    this.root.remove();
  }
}
