// palette.js: reads the colour tokens from css/tokens.css so the 3D scene and
// the canvas charts use exactly the same colours as the rest of the page.

const NAMES = ['void', 'surface', 'surface-2', 'hairline', 'ink', 'ink-dim', 'life', 'warn', 'kill', 'pass', 'demo'];
const listeners = new Set();
let cache = null;

function read() {
  const cs = getComputedStyle(document.documentElement);
  const out = {};
  for (const n of NAMES) {
    const key = n.replace(/-(\w)/g, (_, c) => c.toUpperCase());
    out[key] = cs.getPropertyValue(`--${n}`).trim() || '#888888';
  }
  out.theme = document.documentElement.dataset.theme || 'dark';
  return out;
}

export function colors() {
  if (!cache) cache = read();
  return cache;
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  cache = null;
  const c = colors();
  for (const fn of listeners) fn(c);
}

export function onTheme(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Colour for a usage band. */
export function bandColor(b, c = colors()) {
  return b === 'kill' ? c.kill : b === 'warn' ? c.warn : c.life;
}
