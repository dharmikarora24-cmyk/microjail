// dashboard.js: the main page. Host panorama, the three limits in plain
// words (S3), one card per jail (M1, M2), and the kernel events table (M4).
// Shows the empty state when no jails run (M6).

import { el, icon, setText, clear } from '../dom.js';
import { mbRound, pct, int, seconds, programName } from '../format.js';
import { JailCard } from './card.js';
import { DEFAULT_LIMITS } from '../validate.js';
import { reducedMotion } from '../motion.js';
import { createHero2D } from './hero2d.js';

const START_CMD = 'sudo ./microjail run -- /bin/sh';

function copyButton(text) {
  const label = el('span', { text: 'Copy command' });
  const b = el('button', { class: 'btn', type: 'button' }, icon('copy'), label);
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      setText(label, 'Copied');
    } catch {
      setText(label, 'Select and copy it manually');
    }
    setTimeout(() => setText(label, 'Copy command'), 1800);
  });
  return b;
}

export function mountDashboard(ctx, main) {
  const { store } = ctx;
  const cards = new Map();
  let host = null;
  let destroyed = false;

  /* Hero */
  const heroView = el('div', { class: 'view', 'aria-hidden': 'true' });
  const heroTitle = el('h1', { class: 'hero-title' });
  const heroSub = el('p', { class: 'hero-sub' });
  const key = (cls, label, text) => el('li', {}, el('span', { class: `key-glyph ${cls}`, 'aria-hidden': 'true' }), el('b', { text: label }), ` ${text}`);
  const legend = el('ul', { class: 'legend', 'aria-label': 'What the picture shows' },
    key('k-box', 'Glass box:', 'one jail, a program locked in by MicroJail'),
    key('k-tower', 'Tower:', 'this computer, the host'),
    key('k-liquid', 'Liquid:', 'memory used; the top is the 256 MB limit'),
    key('k-ring', 'Ring:', 'CPU use; it spins faster when busy'),
    key('k-dots', 'Dots:', 'processes, up to 64'),
    key('k-cable', 'Cable:', 'the jail\u2019s network link to the host'));
  const hero = el('section', { class: 'hero', 'aria-label': 'Overview' }, heroView, el('div', { class: 'wrap hero-copy' }, heroTitle, heroSub, legend));
  let hero2d = null;
  if (!ctx.stage) {
    hero.prepend(el('div', { class: 'hero-fallback', 'aria-hidden': 'true' }));
    hero2d = createHero2D(heroView);
  }

  /* Limits */
  const limMem = el('span', { class: 'num', text: '256 MB' });
  const limCpu = el('span', { class: 'num', text: '50%' });
  const limPid = el('span', { class: 'num', text: '64' });
  const limits = el('section', { class: 'section wrap', 'aria-labelledby': 'limits-h' },
    el('div', { class: 'section-head' }, el('h2', { id: 'limits-h', text: 'The limits every jail gets' }), el('p', { text: 'Set with cgroups v2. The kernel enforces them, not MicroJail.' })),
    el('div', { class: 'limits' },
      el('div', { class: 'limit' }, el('h3', { text: 'Memory' }), limMem, el('p', { text: 'If the program tries to use more, the kernel kills it on the spot. That is an OOM kill.' })),
      el('div', { class: 'limit' }, el('h3', { text: 'CPU' }), limCpu, el('p', { text: 'Share of one CPU core. Whenever the program wants more, the kernel pauses it for a moment. That is throttling.' })),
      el('div', { class: 'limit' }, el('h3', { text: 'Processes' }), limPid, el('p', { text: 'Once this many processes are running inside the jail, the kernel refuses to start another one.' }))));

  /* Jails */
  const grid = el('div', { class: 'grid' });
  const jailsHead = el('p', { text: '' });
  const jailsSection = el('section', { class: 'section wrap', 'aria-labelledby': 'jails-h' },
    el('div', { class: 'section-head' }, el('h2', { id: 'jails-h', text: 'Jails' }), jailsHead),
    el('p', { class: 'section-intro', text: 'Each card is one jail: a program MicroJail has locked inside the four walls. The name starting with mj- is the ID MicroJail gave that jail. Select a card to see it up close.' }),
    grid);

  const empty = el('div', { class: 'empty' },
    el('h2', { text: 'No jails running' }),
    el('p', { text: 'Start one from a terminal on this machine. It will appear here within two seconds.' }),
    el('div', { class: 'cmd-line' }, el('code', { text: START_CMD }), copyButton(START_CMD)));

  /* Kernel events */
  const tbody = el('tbody');
  const th = (label, field) => el('th', { scope: 'col' }, label, field ? el('code', { text: field }) : null);
  const events = el('section', { class: 'section wrap', 'aria-labelledby': 'events-h' },
    el('div', { class: 'section-head' }, el('h2', { id: 'events-h', text: 'What the kernel has done' }), el('p', { text: 'Counted by the kernel itself, per jail. A number going up means a limit just did its job.' })),
    el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, th('Jail'), th('Memory kills', 'oom_kill'), th('CPU pauses', 'cpu_nr_throttled'), th('Time paused (s)', 'cpu_throttled_usec'), th('Blocked process starts', 'pids_max_hits'))),
      tbody)));
  const rows = new Map();

  main.append(hero, limits, jailsSection, events);

  if (ctx.stage) {
    import('../three/host.js').then(({ HostScene }) => {
      if (destroyed) return;
      host = new HostScene(ctx.stage, heroView);
      if (store.s.state) { host.setHost(store.s.state.host); host.setJails(store.s.state.jails, true); }
      host.setConnection(store.s.connection);
    }).catch((err) => console.warn('[dashboard] host scene failed', err));
  }

  function renderHero(state) {
    const running = state.jails.filter((j) => j.status === 'running').length;
    const killed = state.jails.filter((j) => j.events.oom_kill > 0);
    clear(heroTitle);
    if (!state.jails.length) heroTitle.append('No jails running');
    else heroTitle.append(el('span', { class: 'num', text: String(running) }), running === 1 ? ' jail running' : ' jails running');
    heroSub.classList.toggle('alert', killed.length > 0);
    if (!state.jails.length) setText(heroSub, `The host ${state.host.hostname} is ready. Start a jail and watch it appear.`);
    else if (killed.length === 1) setText(heroSub, `${killed[0].id} was killed by the kernel for going over its memory limit.`);
    else if (killed.length > 1) setText(heroSub, `${killed.length} jails were killed by the kernel for going over their memory limit.`);
    else {
      const hot = state.jails.filter((j) => j.status === 'running' && j.memRatio >= 0.7);
      setText(heroSub, hot.length ? `${hot.map((j) => j.id).join(', ')} ${hot.length === 1 ? 'is' : 'are'} close to the memory limit.` : 'Every jail is inside its limits.');
    }
  }

  function renderLimits(state) {
    const l = state.jails[0] ? state.jails[0].effective : DEFAULT_LIMITS;
    setText(limMem, `${mbRound(l.memory_bytes)} MB`);
    setText(limCpu, `${pct(l.cpu_percent)}%`);
    setText(limPid, String(l.pids));
  }

  function renderEvents(state) {
    const seen = new Set();
    for (const j of state.jails) {
      seen.add(j.id);
      let r = rows.get(j.id);
      if (!r) {
        const cells = { id: el('td', {}, el('span', { class: 'mono', text: j.id }), el('span', { class: 'dim', text: ` ${programName(j.command)}` })), oom: el('td', { class: 'n oom' }), thr: el('td', { class: 'n' }), us: el('td', { class: 'n' }), pm: el('td', { class: 'n' }) };
        r = { tr: el('tr', {}, cells.id, cells.oom, cells.thr, cells.us, cells.pm), cells };
        rows.set(j.id, r);
      }
      const c = r.cells;
      const bump = (td, text) => {
        if (td.textContent !== text) {
          const had = td.textContent !== '';
          td.textContent = text;
          if (had && !reducedMotion()) { td.classList.remove('bump'); void td.offsetWidth; td.classList.add('bump'); }
        }
      };
      bump(c.oom, int(j.events.oom_kill));
      bump(c.thr, int(j.events.cpu_nr_throttled));
      bump(c.us, seconds(j.events.cpu_throttled_usec));
      bump(c.pm, int(j.events.pids_max_hits));
      r.tr.classList.toggle('is-killed', j.events.oom_kill > 0);
      tbody.append(r.tr); // keeps rows in data order; moving a node does not flicker
    }
    for (const [id, r] of rows) if (!seen.has(id)) { r.tr.remove(); rows.delete(id); }
    events.hidden = state.jails.length === 0;
  }

  function flipGrid(mutate) {
    // FLIP: cards slide to their new place instead of jumping when one leaves.
    const before = new Map([...cards.values()].map((c) => [c, c.root.getBoundingClientRect()]));
    mutate();
    if (reducedMotion()) return;
    for (const [c, r] of before) {
      if (!c.root.isConnected) continue;
      const n = c.root.getBoundingClientRect();
      const dx = r.left - n.left, dy = r.top - n.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      c.root.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }

  function renderGrid(state, initial) {
    const ids = new Set(state.jails.map((j) => j.id));
    for (const j of state.jails) {
      const card = cards.get(j.id);
      if (card) card.update(j);
      else {
        const c = new JailCard(ctx, j, { initial });
        cards.set(j.id, c);
      }
    }
    // Keep DOM order equal to data order, but only move nodes when the order really changed
    // (moving a node restarts its CSS animations).
    const desired = state.jails.map((j) => cards.get(j.id).root);
    const current = [...grid.children].filter((n) => desired.includes(n));
    const same = current.length === desired.length && current.every((n, i) => n === desired[i]);
    if (!same) desired.forEach((n) => grid.append(n));
    for (const [id, c] of cards) {
      if (!ids.has(id) && !c.leaving) {
        c.leaving = true;
        c.leave(() => flipGrid(() => { c.destroy(); cards.delete(id); grid.dataset.count = String(cards.size); }));
      }
    }
    grid.dataset.count = String(state.jails.length);
    setText(jailsHead, state.jails.length ? `${state.jails.length} in total. Select one for details.` : '');
    if (state.jails.length === 0) { if (!empty.isConnected) grid.replaceWith(empty); }
    else if (empty.isConnected) empty.replaceWith(grid);
  }

  let first = true;
  function update(s) {
    const state = s.state;
    if (!state) return;
    renderHero(state);
    renderLimits(state);
    renderGrid(state, first);
    renderEvents(state);
    if (host) { host.setHost(state.host); host.setJails(state.jails, first); }
    if (hero2d) hero2d.update(state);
    first = false;
  }

  const offs = [
    store.on('update', update),
    store.on('connection', (c) => host && host.setConnection(c)),
    store.on('second', () => { for (const c of cards.values()) c.tickUptime(); }),
    store.on('oom', ({ jail }) => { const c = cards.get(jail.id); if (c) c.kill(); if (host) setTimeout(() => host.kill(jail.id), ctx.stage ? 0 : 0); }),
    store.on('throttle', ({ jail }) => { const c = cards.get(jail.id); if (c) c.throttle(); if (host) host.throttle(jail.id); }),
    store.on('pidsmax', ({ jail }) => { const c = cards.get(jail.id); if (c) c.pidsMax(); if (host) host.pidsMax(jail.id); }),
    store.on('reset', () => { for (const c of cards.values()) c.destroy(); cards.clear(); first = true; }),
  ];

  if (store.s.state) update(store.s);

  return {
    title: 'Jails',
    destroy() {
      destroyed = true;
      offs.forEach((off) => off());
      for (const c of cards.values()) c.destroy();
      cards.clear();
      if (host) host.destroy();
      if (hero2d) hero2d.destroy();
    },
  };
}
