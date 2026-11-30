// tests.js: the test results page (brief M5): a PASS / FAIL / PENDING table
// with a summary like "4 of 8 passed".

import { el, svg, icon, setText, clear } from '../dom.js';

const ICON = { PASS: 'check', FAIL: 'x', PENDING: 'clock', UNKNOWN: 'dot' };
const LABEL = { PASS: 'Pass', FAIL: 'Fail', PENDING: 'Pending', UNKNOWN: 'Unknown' };

export function mountTests(ctx, main) {
  const { store } = ctx;
  const R = 62, C = 2 * Math.PI * R;
  const passArc = svg('circle', { class: 'r-pass', cx: 75, cy: 75, r: R, fill: 'none', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-dasharray': `${C} ${C}`, 'stroke-dashoffset': C, transform: 'rotate(-90 75 75)' });
  const failArc = svg('circle', { class: 'r-fail', cx: 75, cy: 75, r: R, fill: 'none', 'stroke-width': 12, 'stroke-dasharray': `${C} ${C}`, 'stroke-dashoffset': C, transform: 'rotate(-90 75 75)' });
  const ring = svg('svg', { class: 'ring', viewBox: '0 0 150 150', 'aria-hidden': 'true' }, svg('circle', { class: 'r-track', cx: 75, cy: 75, r: R, fill: 'none', 'stroke-width': 12 }), failArc, passArc);
  const headline = el('h1');
  const sub = el('p');
  const tbody = el('tbody');
  const emptyRow = el('tr', {}, el('td', { colspan: 2, class: 'dim', text: 'The engine has not reported any tests yet.' }));

  main.append(el('div', { class: 'wrap' },
    el('div', { class: 'tests-head' }, ring, el('div', { class: 'tests-summary' }, headline, sub)),
    el('section', { class: 'section', style: { 'padding-top': '0' }, 'aria-label': 'Test results' },
      el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Result' }), el('th', { scope: 'col', text: 'Test' }))), tbody)))));

  const rows = [];
  function update(s) {
    if (!s.state) return;
    const tests = s.state.tests;
    const pass = tests.filter((t) => t.result === 'PASS').length;
    const fail = tests.filter((t) => t.result === 'FAIL').length;
    const pending = tests.length - pass - fail;
    setText(headline, tests.length ? `${pass} of ${tests.length} passed` : 'No tests yet');
    const parts = [];
    if (fail) parts.push(`${fail} failed`);
    if (pending) parts.push(`${pending} still pending`);
    setText(sub, tests.length ? (parts.length ? `${parts.join(', ')}.` : 'Every test passed.') : 'Results appear here when the engine runs its tests.');
    const pf = tests.length ? pass / tests.length : 0;
    const ff = tests.length ? (pass + fail) / tests.length : 0;
    passArc.style.setProperty('stroke-dashoffset', String(C * (1 - pf)));
    failArc.style.setProperty('stroke-dashoffset', String(C * (1 - ff)));

    if (!tests.length) { clear(tbody); tbody.append(emptyRow); rows.length = 0; return; }
    if (emptyRow.isConnected) emptyRow.remove();
    tests.forEach((t, i) => {
      let r = rows[i];
      if (!r) {
        const badge = el('span', { class: 'result' });
        const name = el('td', { class: 't-name' });
        r = { tr: el('tr', {}, el('td', {}, badge), name), badge, name, result: null };
        rows[i] = r;
        tbody.append(r.tr);
      }
      setText(r.name, t.name);
      if (r.result !== t.result) {
        r.result = t.result;
        r.badge.dataset.r = t.result;
        r.badge.replaceChildren(icon(ICON[t.result]), el('span', { text: LABEL[t.result] }));
      }
    });
    while (rows.length > tests.length) rows.pop().tr.remove();
  }

  const off = store.on('update', update);
  if (store.s.state) update(store.s);
  return { title: 'Tests', destroy() { off(); } };
}
