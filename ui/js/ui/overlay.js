// overlay.js: the page-level states: stale and schema warnings, the
// "Engine not running" panel (brief M7), toasts, and the screen-reader
// announcer. The page never goes blank: the last good data stays visible,
// greyed out, behind the panel.

import { el, icon, setText, clear } from '../dom.js';
import { ago } from '../format.js';

export function createOverlays(ctx) {
  const { store } = ctx;

  /* Strips under the header */
  const strips = el('div', { class: 'strips', 'aria-live': 'polite' });

  /* Engine not running */
  const retryText = el('span', { text: 'Trying again in 2s' });
  const reason = el('p', { class: 'mono dim', text: '' });
  const fileHint = el('li', {}, el('b', { text: 'Open the page through the server, not by double-clicking. ' }), 'Run ./serve.sh and open http://127.0.0.1:8000.');
  const panel = el('div', { class: 'offline', hidden: true, role: 'alertdialog', 'aria-labelledby': 'offline-title', 'aria-describedby': 'offline-desc' },
    el('div', { class: 'offline-box' },
      el('h2', { id: 'offline-title', text: 'Engine not running' }),
      el('p', { id: 'offline-desc', text: 'This page can’t read state.json, the file the MicroJail engine writes every second. It keeps checking and will pick the data up on its own as soon as the file is back.' }),
      reason,
      el('ol', {},
        el('li', {}, el('b', { text: 'Start the engine. ' }), 'For a test run without it: ./tools/fake-engine.sh live'),
        el('li', {}, el('b', { text: 'Check the file is here. ' }), 'state.json must be in the same folder as index.html and readable by your user.'),
        fileHint),
      el('div', { class: 'retry' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), retryText)));

  /* Toasts + screen-reader announcer */
  const toasts = el('div', { class: 'toasts', 'aria-live': 'polite' });
  const live = document.getElementById('live');

  let countdown = 2;
  store.on('second', () => {
    countdown = countdown <= 1 ? 2 : countdown - 1;
    setText(retryText, `Trying again in ${countdown}s`);
  });

  function renderStrips() {
    const s = store.s;
    clear(strips);
    if (location.protocol === 'file:') {
      strips.append(el('div', { class: 'strip', dataset: { kind: 'warn' } }, icon('bolt', { width: 18, height: 18 }), 'This page was opened as a file, so the browser blocks it from reading state.json. Run ./serve.sh and open http://127.0.0.1:8000 instead.'));
    }
    if (s.connection === 'demo') {
      strips.append(el('div', { class: 'strip', dataset: { kind: 'demo' } }, icon('play', { width: 18, height: 18 }), 'Demo mode: this is a scripted replay, not live data from the engine. Press D to go back to live.'));
    }
    if (s.connection === 'stale' && s.state && s.state.generatedAt) {
      const age = ago(Date.now() - s.state.generatedAt);
      strips.append(el('div', { class: 'strip', dataset: { kind: 'warn' } }, icon('clock', { width: 18, height: 18 }), `Stale data: the engine last wrote state.json ${age} ago. The numbers below may be out of date.`));
    }
    for (const w of s.warnings || []) strips.append(el('div', { class: 'strip', dataset: { kind: 'warn' } }, w));
  }

  function renderPanel() {
    const offline = store.s.connection === 'offline';
    panel.hidden = !offline;
    document.documentElement.classList.toggle('is-offline', offline);
    setText(reason, store.s.lastError ? `Last error: ${store.s.lastError}` : '');
  }

  store.on('update', () => { renderStrips(); renderPanel(); });
  store.on('error', () => { renderStrips(); renderPanel(); });
  store.on('connection', () => { renderStrips(); renderPanel(); });
  let lastStaleSecond = -1;
  store.on('second', () => {
    if (store.s.connection === 'stale') {
      const sec = Math.floor(Date.now() / 1000);
      if (sec !== lastStaleSecond) { lastStaleSecond = sec; renderStrips(); }
    }
  });
  renderStrips();

  return {
    strips,
    panel,
    toasts,
    announce(text) {
      if (!live) return;
      live.textContent = '';
      setTimeout(() => { live.textContent = text; }, 50);
    },
    toast(text, ms = 3200) {
      const t = el('div', { class: 'toast', role: 'status', text });
      toasts.append(t);
      setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
    },
  };
}
