// main.js: starts the MicroJail monitor.
//
//   state.json --(fetch every 2 s)--> store --(events)--> views
//                                                  \--> 3D stage (one canvas)
//
// The UI is read-only. It never starts, stops or changes a jail.

import { el, icon } from './dom.js';
import { createStore } from './store.js';
import { createDemo } from './demo.js';
import * as prefs from './prefs.js';
import * as audio from './audio.js';
import { applyTheme } from './palette.js';
import { reducedMotion } from './motion.js';
import { downloadJSON, screenshot } from './export.js';
import { createHeader } from './ui/header.js';
import { createOverlays } from './ui/overlay.js';
import { mountDashboard } from './ui/dashboard.js';
import { mountDetail } from './ui/detail.js';
import { mountTests } from './ui/tests.js';
import { mountArchitecture } from './ui/architecture.js';
import { maybeShowIntro } from './ui/intro.js';

const QUALITY_LABEL = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low', '2d': '2D' };
const QUALITY_CYCLE = ['auto', 'high', 'medium', 'low', '2d'];

async function boot() {
  applyTheme(prefs.get('theme'));
  document.documentElement.classList.toggle('present', !!prefs.get('present'));

  const store = createStore({ url: 'state.json' });
  const ctx = { store, stage: null, actions: {}, overlays: null, tierName: '2d' };

  /* ---------- 3D stage (optional: everything works without it) ---------- */
  async function startStage() {
    const wanted = prefs.get('quality');
    if (wanted === '2d') { ctx.stage = null; ctx.tierName = '2d'; return; }
    try {
      const q = await import('./three/quality.js');
      const info = q.probe();
      if (!info.ok) { ctx.stage = null; ctx.tierName = '2d'; ctx.renderer = info.renderer; return; }
      ctx.renderer = info.renderer;
      const tier = wanted === 'auto' ? q.tierFor(info.renderer) : wanted;
      const { Stage } = await import('./three/stage.js');
      ctx.stage = Stage.create(tier, {
        onTierChange: (name) => {
          ctx.tierName = name;
          refreshQualityLabel();
          if (prefs.get('quality') === 'auto') ctx.overlays.toast(`3D quality lowered to ${QUALITY_LABEL[name]} to keep things smooth.`);
        },
        onLost: () => {
          ctx.overlays.toast('The graphics driver reset. Switched to 2D so nothing stops.');
          ctx.stage = null;
          ctx.tierName = '2d';
          refreshQualityLabel();
          render();
        },
      });
      ctx.stage && (ctx.stage.auto = wanted === 'auto');
      ctx.tierName = ctx.stage ? ctx.stage.tier.name : '2d';
    } catch (err) {
      console.warn('[main] 3D not available, using 2D', err);
      ctx.stage = null;
      ctx.tierName = '2d';
    }
  }
  await startStage();

  /* ---------- Shell ---------- */
  const app = document.getElementById('app');
  const main = document.getElementById('main');
  const overlays = createOverlays(ctx);
  ctx.overlays = overlays;
  const header = createHeader(ctx);
  const footer = el('footer', { class: 'footer' }, el('div', { class: 'wrap footer-inner' },
    el('span', { text: 'MicroJail monitor. Read-only: this page can watch jails but never start, stop or change them.' }),
    el('span', { class: 'tier', text: '' })));
  const tierText = footer.querySelector('.tier');
  app.prepend(header.root, overlays.strips);
  // Sticky panels sit under the header; its height changes when it wraps on narrow screens.
  const measureHeader = () => document.documentElement.style.setProperty('--header-real', `${header.root.offsetHeight}px`);
  if (window.ResizeObserver) new ResizeObserver(measureHeader).observe(header.root);
  measureHeader();
  app.append(footer);
  document.body.append(overlays.panel, overlays.toasts);

  function refreshQualityLabel() {
    const pref = prefs.get('quality');
    const actual = ctx.stage ? ctx.stage.tier.name : '2d';
    header.setQuality(pref === 'auto' ? `Auto` : QUALITY_LABEL[pref]);
    tierText.textContent = `3D quality: ${QUALITY_LABEL[actual]}${pref === 'auto' ? ' (automatic)' : ''}${ctx.renderer ? `. Graphics: ${ctx.renderer}` : ''}`;
  }

  /* ---------- Router ---------- */
  let current = null;
  function parseRoute() {
    const hash = location.hash.replace(/^#\/?/, '');
    const [page, ...rest] = hash.split('/');
    if (page === 'jail' && rest.length) return { name: 'detail', id: decodeURIComponent(rest.join('/')) };
    if (page === 'tests') return { name: 'tests' };
    if (page === 'architecture') return { name: 'architecture' };
    return { name: 'dashboard' };
  }
  function render() {
    const route = parseRoute();
    const swap = () => {
      if (current) current.destroy();
      main.replaceChildren();
      const mount = { dashboard: mountDashboard, tests: mountTests, architecture: mountArchitecture }[route.name];
      current = route.name === 'detail' ? mountDetail(ctx, main, route.id) : mount(ctx, main);
      document.title = route.name === 'dashboard' ? 'MicroJail monitor' : `${current.title} – MicroJail monitor`;
      header.setRoute(route.name === 'detail' ? 'dashboard' : route.name);
      window.scrollTo(0, 0);
    };
    if (document.startViewTransition && !reducedMotion() && current) document.startViewTransition(swap);
    else swap();
  }
  window.addEventListener('hashchange', () => { render(); main.focus({ preventScroll: true }); });

  /* ---------- Actions (UI settings only) ---------- */
  const actions = ctx.actions;
  actions.toggleTheme = () => {
    const next = prefs.get('theme') === 'dark' ? 'light' : 'dark';
    prefs.set('theme', next);
    applyTheme(next);
    header.setTheme(next);
  };
  actions.toggleSound = () => {
    const on = !prefs.get('sound');
    prefs.set('sound', on);
    audio.setEnabled(on);
    header.setSound(on);
    if (on) { audio.click(); overlays.toast('Sound on. You will hear the kernel kill a jail.'); }
  };
  actions.togglePresent = () => {
    const on = !prefs.get('present');
    prefs.set('present', on);
    document.documentElement.classList.toggle('present', on);
    header.setPresent(on);
  };
  actions.toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => overlays.toast('Full screen is not allowed here. Press F11 instead.'));
  };
  let demoOn = false;
  actions.toggleDemo = () => {
    demoOn = !demoOn;
    store.setDemo(demoOn ? createDemo() : null);
    header.setDemo(demoOn);
    overlays.toast(demoOn ? 'Demo mode on: scripted data, clearly labelled.' : 'Demo mode off: back to live data from state.json.');
  };
  actions.cycleQuality = async () => {
    const i = QUALITY_CYCLE.indexOf(prefs.get('quality'));
    const next = QUALITY_CYCLE[(i + 1) % QUALITY_CYCLE.length];
    prefs.set('quality', next);
    const was3D = !!ctx.stage;
    if (next === '2d') {
      if (ctx.stage) { ctx.stage.dispose(); ctx.stage = null; }
    } else if (ctx.stage) {
      if (next === 'auto') ctx.stage.auto = true;
      else ctx.stage.setTier(next, false);
    } else {
      await startStage();
    }
    refreshQualityLabel();
    if (was3D !== !!ctx.stage) render();
    overlays.toast(`3D quality: ${QUALITY_LABEL[next]}`);
  };
  actions.replayIntro = () => maybeShowIntro(ctx, { force: true });
  actions.exportJSON = () => {
    if (!downloadJSON(store.s.state)) overlays.toast('There is no data to export yet.');
  };
  actions.screenshot = async () => {
    try { await screenshot(); } catch (err) { if (err && err.name !== 'NotAllowedError') overlays.toast(err.message || 'Screenshot failed.'); }
  };

  /* ---------- Shortcuts ---------- */
  const keys = [
    ['1', 'Jails'], ['2', 'Tests'], ['3', 'How it works'],
    ['T', 'Light or dark theme'], ['S', 'Sound on or off'], ['P', 'Presentation mode (bigger text)'], ['F', 'Full screen'],
    ['D', 'Demo mode'], ['Q', 'Change 3D quality'], ['I', 'Replay the intro'], ['Esc', 'Back to all jails'], ['?', 'This list'],
  ];
  const dialog = el('dialog', { class: 'modal', 'aria-labelledby': 'keys-h' },
    el('h2', { id: 'keys-h', text: 'Keyboard shortcuts' }),
    el('dl', { class: 'keys' }, keys.flatMap(([k, label]) => [el('dt', {}, el('kbd', { text: k })), el('dd', { text: label })])),
    el('form', { method: 'dialog' }, el('button', { class: 'btn', type: 'submit' }, icon('check'), 'Close')));
  document.body.append(dialog);
  actions.showShortcuts = () => { if (!dialog.open) dialog.showModal(); };

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (dialog.open && e.key !== 'Escape') return;
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    const k = e.key.toLowerCase();
    const map = {
      1: () => { location.hash = '#/'; }, 2: () => { location.hash = '#/tests'; }, 3: () => { location.hash = '#/architecture'; },
      t: actions.toggleTheme, s: actions.toggleSound, p: actions.togglePresent, f: actions.toggleFullscreen,
      d: actions.toggleDemo, q: actions.cycleQuality, '?': actions.showShortcuts,
      i: actions.replayIntro,
      escape: () => { if (!dialog.open && location.hash.startsWith('#/jail/')) location.hash = '#/'; },
    };
    if (map[k]) { e.preventDefault(); map[k](); }
  });

  /* ---------- Sound + announcements for kernel events ---------- */
  audio.setEnabled(false); // browsers need a click first; the toggle provides it
  if (prefs.get('sound')) prefs.set('sound', false);
  store.on('oom', ({ jail }) => {
    if (ctx.stage && !reducedMotion()) ctx.stage.hitStop(120);
    audio.kill();
    overlays.announce(`Jail ${jail.id} was killed by the kernel: it hit its memory limit.`);
  });
  store.on('threshold', ({ jail, to }) => {
    if (to === 'kill' && jail.status === 'running') { audio.alarm(); overlays.announce(`Jail ${jail.id} is above 90% of its memory limit.`); }
  });
  store.on('jail:added', ({ jail, initial }) => { if (!initial) overlays.announce(`New jail ${jail.id} started.`); });
  store.on('jail:removed', ({ id }) => overlays.announce(`Jail ${id} is gone.`));

  header.setTheme(prefs.get('theme'));
  header.setSound(false);
  header.setPresent(!!prefs.get('present'));
  header.setDemo(false);
  refreshQualityLabel();

  render();
  // <html data-autodemo> starts in demo mode: used for hosted previews where no engine exists.
  // The page still labels everything "Demo data", and D switches back to live state.json.
  let demoParam = false;
  try { demoParam = new URLSearchParams(location.search).get('demo') === '1'; } catch { /* ignore */ }
  /* demo auto-start disabled: this copy shows real engine data only */
  store.start();
  maybeShowIntro(ctx); // every time the site is opened; the dashboard loads underneath
  // Reopening a page from the browser's back/forward cache doesn't run this file again,
  // so play the intro then too. (Switching windows or tabs does not trigger this.)
  window.addEventListener('pageshow', (e) => { if (e.persisted) actions.replayIntro(); });
}

boot().catch((err) => {
  // Last line of defence: never leave a blank page.
  console.error('[main] failed to start', err);
  const main = document.getElementById('main');
  if (main) {
    main.replaceChildren(el('div', { class: 'wrap empty', style: { 'margin-top': '48px' } },
      el('h2', { text: 'The monitor could not start' }),
      el('p', { text: `Reason: ${err && err.message ? err.message : String(err)}` }),
      el('p', { text: 'Reload the page. If this keeps happening, open it with ?quality=2d at the end of the address.' })));
  }
});
