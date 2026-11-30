// detail.js: one jail up close (brief S1). The orbitable 3D cell with its
// four labelled walls, every number for that jail, and 60-second charts
// built from the polls kept in this browser.

import { el, icon, setText, setAttr } from '../dom.js';
import { mb, mbRound, pct, int, seconds, uptime, clockTime, band, MB, programName, statePhrase } from '../format.js';
import { AnimatedNumber, reducedMotion } from '../motion.js';
import { createCellView } from '../cellview.js';
import { statusBadge, updateBadge, createGauge, createPids } from './card.js';
import { LineChart } from './chart.js';
import { WALLS_INFO } from './walls.js';

export function mountDetail(ctx, main, id) {
  const { store } = ctx;
  let jail = null;
  let cv = null;
  let destroyed = false;
  let receivedAt = Date.now();

  const back = el('a', { class: 'back', href: '#/' }, icon('back'), 'All jails');

  /* Stage */
  const view = el('div', { class: 'view' });
  const bannerTitle = el('strong', { text: 'Killed by kernel: memory limit' });
  const bannerSub = el('span');
  const banner = el('div', { class: 'kill-banner', role: 'alert', hidden: true }, bannerTitle, bannerSub);
  const stageBox = el('div', { class: 'detail-stage' }, view, el('p', { class: 'detail-hint', text: ctx.stage ? 'Drag to rotate. Hover a wall to see what it does.' : '' }), banner);

  /* Panel */
  const title = el('h1', { text: id });
  const subId = el('span', { class: 'mono', text: id });
  const subPhrase = el('span', { text: '' });
  const badge = statusBadge('unknown');
  const cmd = el('p', { class: 'card-cmd' });
  const memNum = el('span', { class: 'num' });
  const memUnit = el('small', { text: 'MB of 256' });
  const memAnim = new AnimatedNumber(memNum, (v) => mb(v));
  const memBar = el('div', { class: 'bar' }, el('div', { class: 'bar-fill' }), el('div', { class: 'bar-ticks' }, el('i', { style: { left: '70%' } }), el('i', { style: { left: '90%' } })), el('div', { class: 'bar-peak' }));
  const gauge = createGauge();
  const cpuVal = el('span', { class: 'num meter-val' });
  const cpuAnim = new AnimatedNumber(cpuVal, (v) => pct(v));
  const cpuUnit = el('small', { text: '% of 50%' });
  const gaugeWrap = el('div', { class: 'gauge' }, gauge.node, el('div', {}, el('div', { class: 'meter-label', text: 'CPU' }), el('div', {}, cpuVal, cpuUnit)));
  let pids = createPids(64);
  const pidWrap = el('div', { class: 'meter' });
  const pidVal = el('span', { class: 'num meter-val' });
  const pidUnit = el('small', { text: '/ 64' });

  const fact = (label) => { const dd = el('dd', { text: '' }); return [el('div', {}, el('dt', { text: label }), dd), dd]; };
  const [fHostPid, dHostPid] = fact('Host PID');
  const [fHostname, dHostname] = fact('Hostname inside');
  const [fIp, dIp] = fact('IP address');
  const [fStarted, dStarted] = fact('Started at');
  const [fUptime, dUptime] = fact('Uptime');
  const [fOom, dOom] = fact('Memory kills');
  const [fThr, dThr] = fact('CPU pauses');
  const [fThrS, dThrS] = fact('Time paused');
  const [fPmax, dPmax] = fact('Blocked process starts');

  const wallButtons = WALLS_INFO.map((w, i) => {
    const b = el('button', { type: 'button', 'aria-pressed': 'false' }, el('span', { class: 'w-swatch' }), el('span', { class: 'w-name', text: `${w.name}: ${w.tech}` }), el('span', { class: 'w-desc', text: w.desc }));
    b.addEventListener('mouseenter', () => setHi(i));
    b.addEventListener('focus', () => setHi(i));
    b.addEventListener('mouseleave', () => setHi(-1));
    b.addEventListener('blur', () => setHi(-1));
    b.addEventListener('click', () => setHi(i));
    return b;
  });
  function setHi(i) {
    wallButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    if (cv) cv.highlight(i);
  }

  const panel = el('div', { class: 'panel' },
    el('div', { class: 'detail-title' }, el('div', { class: 'card-title' }, title, badge), el('p', { class: 'card-sub' }, 'Jail ', subId, ': ', subPhrase), cmd),
    el('div', { class: 'big-mem' }, el('span', { class: 'meter-label', text: 'Memory in use' }), el('div', {}, memNum, memUnit), memBar),
    el('div', { class: 'meters-row' }, gaugeWrap, pidWrap),
    el('dl', { class: 'facts' }, fHostPid, fHostname, fIp, fStarted, fUptime, fOom, fThr, fThrS, fPmax),
    el('div', {}, el('h2', { class: 'meter-label', text: 'The four walls', style: { 'margin-bottom': '6px' } }), el('ul', { class: 'walls' }, wallButtons.map((b) => el('li', {}, b)))));
  pidWrap.append(el('div', { class: 'meter-top' }, el('span', { class: 'meter-label', text: 'Processes' }), el('span', {}, pidVal, pidUnit)), pids.node);

  /* Charts */
  const memCanvas = el('canvas', { class: 'chart', role: 'img', 'aria-label': 'Memory over the last 60 seconds' });
  const cpuCanvas = el('canvas', { class: 'chart', role: 'img', 'aria-label': 'CPU over the last 60 seconds' });
  const memNow = el('span');
  const cpuNow = el('span');
  const charts = el('section', { class: 'section charts', 'aria-label': 'Last 60 seconds' },
    el('div', { class: 'chart-card' }, el('h3', {}, 'Memory, last 60 seconds', memNow), memCanvas),
    el('div', { class: 'chart-card' }, el('h3', {}, 'CPU, last 60 seconds', cpuNow), cpuCanvas));

  const content = el('div', { class: 'wrap' }, back, el('div', { class: 'detail' }, stageBox, panel), charts);
  const gone = el('div', { class: 'wrap' }, back.cloneNode(true), el('div', { class: 'gone' }, el('h1', { class: 'num', text: 'This jail is no longer running', style: { 'font-size': 'var(--step-3)' } }), el('p', { class: 'dim', text: `${id} is not in the engine’s list any more. It may have finished and been cleaned up.` }), el('a', { class: 'btn', href: '#/', text: 'Back to all jails' })));
  main.append(content);

  const memChart = new LineChart(memCanvas, { max: () => (jail ? jail.effective.memory_bytes * 1.08 : 256 * MB), limit: () => (jail ? jail.effective.memory_bytes : null), format: (v) => `${Math.round(v / MB)}`, ticks: () => [0, 0.25, 0.5, 0.75, 1].map((f) => f * (jail ? jail.effective.memory_bytes : 256 * MB)) });
  const cpuChart = new LineChart(cpuCanvas, { max: () => (jail ? Math.max(100, jail.effective.cpu_percent * 1.2) : 100), limit: () => (jail ? jail.effective.cpu_percent : null), format: (v) => `${Math.round(v)}%`, ticks: () => [0, 25, 50, 75, 100] });

  function renderBanner(slam) {
    const show = jail && jail.events.oom_kill > 0;
    banner.hidden = !show;
    if (!show) return;
    setText(bannerTitle, `Killed by kernel: memory limit${jail.events.oom_kill > 1 ? ` ×${jail.events.oom_kill}` : ''}`);
    setText(bannerSub, `Peak ${mb(jail.usage.memory_peak_bytes)} MB of ${mbRound(jail.effective.memory_bytes)} MB allowed`);
    if (slam && !reducedMotion()) { banner.classList.remove('slam'); void banner.offsetWidth; banner.classList.add('slam'); }
  }

  function render(j) {
    jail = j;
    receivedAt = Date.now();
    document.title = `${j.id} – MicroJail monitor`;
    updateBadge(badge, j.status);
    setText(cmd, j.command);
    setText(title, programName(j.command));
    setText(subPhrase, statePhrase(j));
    memAnim.set(j.usage.memory_bytes);
    setText(memUnit, `MB of ${mbRound(j.effective.memory_bytes)}`);
    const b = j.status === 'killed' ? 'kill' : band(j.memRatio);
    setAttr(memBar, 'data-band', b);
    memBar.querySelector('.bar-fill').style.setProperty('width', `${Math.min(100, j.memRatio * 100).toFixed(2)}%`);
    memBar.querySelector('.bar-fill').style.setProperty('transition', reducedMotion() ? 'none' : 'width 1.6s cubic-bezier(.2,.8,.2,1), background .48s');
    memBar.querySelector('.bar-peak').style.setProperty('left', `calc(${Math.min(100, j.peakRatio * 100).toFixed(2)}% - 1px)`);
    cpuAnim.set(j.usage.cpu_percent);
    setText(cpuUnit, `% of ${pct(j.effective.cpu_percent)}%`);
    gauge.set(j.usage.cpu_percent, j.effective.cpu_percent);
    setAttr(gaugeWrap, 'data-band', j.cpuRatio > 0.98 ? 'warn' : 'ok');
    setText(pidVal, String(j.usage.pids));
    setText(pidUnit, `/ ${j.effective.pids}`);
    pids.set(j.usage.pids);
    setAttr(pids.node, 'data-band', j.pidRatio >= 1 ? 'warn' : 'ok');
    setText(dHostPid, j.host_pid == null ? 'unknown' : String(j.host_pid));
    setText(dHostname, j.hostname || 'not set');
    setText(dIp, j.ip || 'no network');
    setText(dStarted, j.started_at ? clockTime(j.started_at) : 'unknown');
    setText(dOom, int(j.events.oom_kill));
    setText(dThr, int(j.events.cpu_nr_throttled));
    setText(dThrS, `${seconds(j.events.cpu_throttled_usec)} s`);
    setText(dPmax, int(j.events.pids_max_hits));
    tick();
    renderBanner(false);
    const h = store.history(j.id);
    if (h) {
      memChart.setData(h.mem, h.peak);
      cpuChart.setData(h.cpu);
    }
    setText(memNow, `${mb(j.usage.memory_bytes)} MB now`);
    setText(cpuNow, `${pct(j.usage.cpu_percent)}% now`);
    if (cv) cv.setData(j);
  }

  function tick() {
    if (!jail) return;
    const extra = jail.status === 'running' ? Math.min(2.5, (Date.now() - receivedAt) / 1000) : 0;
    setText(dUptime, uptime(jail.uptime_sec + extra));
  }

  function showGone() {
    if (content.isConnected) content.replaceWith(gone);
  }

  function update(s) {
    if (!s.state) return;
    const j = s.state.jails.find((x) => x.id === id);
    if (!j) { showGone(); return; }
    if (!content.isConnected) gone.replaceWith(content);
    const first = !jail;
    render(j);
    if (first) {
      pids.node.replaceWith((pids = createPids(j.effective.pids)).node);
      pids.set(j.usage.pids);
      createCellView(ctx, view, j, 'detail', { onHover: (i) => wallButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))) }).then((made) => {
        if (destroyed) { made.destroy(); return; }
        cv = made;
        cv.setData(jail);
        if (cv.settle) cv.settle();
      });
    }
  }

  const offs = [
    store.on('update', update),
    store.on('second', tick),
    store.on('oom', ({ jail: j }) => {
      if (j.id !== id) return;
      if (cv) cv.kill();
      setTimeout(() => renderBanner(true), reducedMotion() ? 0 : 400);
    }),
    store.on('throttle', ({ jail: j }) => { if (j.id === id && cv) cv.throttle(); }),
    store.on('pidsmax', ({ jail: j }) => { if (j.id === id) { if (cv) cv.pidsMax(); if (!reducedMotion()) pids.flash(); } }),
  ];
  if (store.s.state) update(store.s);

  return {
    title: id,
    destroy() {
      destroyed = true;
      offs.forEach((o) => o());
      if (cv) cv.destroy();
      memAnim.destroy();
      cpuAnim.destroy();
      memChart.destroy();
      cpuChart.destroy();
    },
  };
}
