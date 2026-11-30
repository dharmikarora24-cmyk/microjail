// header.js: brand, host info, navigation, connection status and UI toggles.
// Every toggle here changes only how the page looks. Nothing here can touch a
// jail: the UI is read-only by design (brief M8).

import { el, icon, brandMark, setText, setAttr } from '../dom.js';
import { ago } from '../format.js';

export function createHeader(ctx) {
  const { store, actions } = ctx;

  const hostName = el('b', { text: 'unknown' });
  const hostKernel = el('b', { text: 'unknown' });
  const hostCgroup = el('b', { text: 'unknown' });
  const host = el('div', { class: 'host', 'aria-label': 'Host machine' },
    el('span', {}, 'Host ', hostName), el('span', {}, 'Kernel ', hostKernel), el('span', {}, 'cgroup ', hostCgroup));

  const links = [
    ['#/', 'Jails', 'dashboard'],
    ['#/tests', 'Tests', 'tests'],
    ['#/architecture', 'How it works', 'architecture'],
  ].map(([href, label, route]) => el('a', { href, text: label, dataset: { route } }));
  const nav = el('nav', { class: 'nav', 'aria-label': 'Pages' }, links);

  const pillLabel = el('strong', { text: 'Connecting' });
  const pillDetail = el('span', { class: 'dim', text: '' });
  const pill = el('div', { class: 'pill', role: 'status', 'aria-live': 'polite', dataset: { state: 'connecting' } }, el('span', { class: 'dot', 'aria-hidden': 'true' }), pillLabel, pillDetail);

  const btn = (name, label, key, onClick, extraClass = '') => {
    const b = el('button', { class: `icon-btn ${extraClass}`, type: 'button', title: `${label} (${key})`, 'aria-label': label, onclick: onClick }, icon(name));
    return b;
  };

  const themeBtn = btn('moon', 'Switch theme', 'T', () => actions.toggleTheme());
  const soundBtn = btn('mute', 'Turn sound on', 'S', () => actions.toggleSound(), 'opt');
  const presentBtn = btn('present', 'Presentation mode', 'P', () => actions.togglePresent(), 'opt');
  const fullBtn = btn('fullscreen', 'Full screen', 'F', () => actions.toggleFullscreen(), 'opt');
  const demoBtn = btn('play', 'Demo mode', 'D', () => actions.toggleDemo(), 'opt');
  const keysBtn = btn('keyboard', 'Keyboard shortcuts', '?', () => actions.showShortcuts(), 'opt');
  const introBtn = el('button', { class: 'icon-btn quality-btn', type: 'button', title: 'Replay the intro (I)', 'aria-label': 'Replay the intro', onclick: () => actions.replayIntro() }, icon('bars'), el('span', { text: 'Intro' }));
  const qualityText = el('span', { text: 'Auto' });
  const qualityBtn = el('button', { class: 'icon-btn quality-btn opt', type: 'button', title: '3D quality: click to change (Q)', 'aria-label': '3D quality', onclick: () => actions.cycleQuality() }, icon('cube'), qualityText);

  const menu = el('div', { class: 'menu', role: 'menu', hidden: true },
    el('button', { type: 'button', role: 'menuitem', text: 'Download data as JSON', onclick: () => { closeMenu(); actions.exportJSON(); } }),
    el('button', { type: 'button', role: 'menuitem', text: 'Save a screenshot', onclick: () => { closeMenu(); actions.screenshot(); } }));
  const exportBtn = el('button', { class: 'icon-btn', type: 'button', title: 'Export', 'aria-label': 'Export', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => (menu.hidden ? openMenu() : closeMenu()) }, icon('download'));
  const menuWrap = el('div', { class: 'menu-wrap opt' }, exportBtn, menu);
  function openMenu() { menu.hidden = false; exportBtn.setAttribute('aria-expanded', 'true'); menu.querySelector('button').focus(); }
  function closeMenu() { menu.hidden = true; exportBtn.setAttribute('aria-expanded', 'false'); }
  document.addEventListener('click', (e) => { if (!menuWrap.contains(e.target)) closeMenu(); });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); exportBtn.focus(); } });

  const tools = el('div', { class: 'tools' }, pill, introBtn, qualityBtn, demoBtn, soundBtn, themeBtn, presentBtn, fullBtn, menuWrap, keysBtn);

  const root = el('header', { class: 'header' },
    el('div', { class: 'wrap header-inner' },
      el('a', { class: 'brand', href: '#/', 'aria-label': 'MicroJail, all jails' }, brandMark(), el('span', { class: 'brand-name', text: 'MicroJail' })),
      host, nav, tools));

  function renderPill() {
    const s = store.s;
    const c = s.connection;
    setAttr(pill, 'data-state', c);
    const age = s.state && s.state.generatedAt ? Date.now() - s.state.generatedAt : null;
    if (c === 'live') { setText(pillLabel, 'Live'); setText(pillDetail, age != null ? `updated ${ago(age)} ago` : ''); }
    else if (c === 'stale') { setText(pillLabel, 'Stale'); setText(pillDetail, age != null ? `data ${ago(age)} old` : ''); }
    else if (c === 'offline') { setText(pillLabel, 'Engine not running'); setText(pillDetail, ''); }
    else if (c === 'demo') { setText(pillLabel, 'Demo data'); setText(pillDetail, 'not live'); }
    else { setText(pillLabel, 'Connecting'); setText(pillDetail, ''); }
  }

  store.on('update', (s) => {
    setText(hostName, s.state.host.hostname);
    setText(hostKernel, s.state.host.kernel);
    setText(hostCgroup, s.state.host.cgroup);
    renderPill();
  });
  store.on('connection', renderPill);
  store.on('second', renderPill);

  function swapIcon(button, name) { button.replaceChildren(icon(name)); }

  return {
    root,
    setRoute(route) {
      for (const a of links) {
        if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    },
    setTheme(theme) { swapIcon(themeBtn, theme === 'dark' ? 'sun' : 'moon'); themeBtn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'); },
    setSound(on) { swapIcon(soundBtn, on ? 'sound' : 'mute'); soundBtn.setAttribute('aria-pressed', String(on)); soundBtn.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on'); },
    setPresent(on) { presentBtn.setAttribute('aria-pressed', String(on)); },
    setDemo(on) { demoBtn.setAttribute('aria-pressed', String(on)); demoBtn.setAttribute('aria-label', on ? 'Stop demo mode' : 'Demo mode'); },
    setQuality(label) { setText(qualityText, label); },
  };
}
