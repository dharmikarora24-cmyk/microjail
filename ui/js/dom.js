// dom.js: the only way this app creates DOM.
// Security rule: data from state.json is ALWAYS set with textContent or
// setAttribute, never parsed as HTML. There is no innerHTML anywhere in the app.

const SVG_NS = 'http://www.w3.org/2000/svg';

function applyProps(node, props) {
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') node.setAttribute('class', value);
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style') for (const [p, v] of Object.entries(value)) node.style.setProperty(p, v);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
}

function appendAll(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** el('div', { class: 'x', text: untrusted }, ...children) */
export function el(tag, props, ...children) {
  const node = document.createElement(tag);
  applyProps(node, props);
  appendAll(node, children);
  return node;
}

/** SVG element with attributes (static icons and charts only). */
export function svg(tag, props, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  applyProps(node, props);
  appendAll(node, children);
  return node;
}

/** Update text only when it changed: avoids layout work and flicker. */
export function setText(node, value) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

export function setAttr(node, name, value) {
  const v = String(value);
  if (node.getAttribute(name) !== v) node.setAttribute(name, v);
}

export function clear(node) {
  while (node.firstChild) node.firstChild.remove();
}

/* ---------- Icons (static paths, 24x24 viewBox, stroke-based) ---------- */
const ICONS = {
  sun: ['M12 4V2M12 22v-2M4.9 4.9 3.5 3.5M20.5 20.5l-1.4-1.4M4 12H2M22 12h-2M4.9 19.1l-1.4 1.4M20.5 3.5l-1.4 1.4', 'circle:12,12,4'],
  moon: ['M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z'],
  sound: ['M4 9v6h4l5 4V5L8 9H4Z', 'M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12'],
  mute: ['M4 9v6h4l5 4V5L8 9H4Z', 'M17 9l5 6M22 9l-5 6'],
  present: ['M3 4h18v12H3z', 'M8 20h8M12 16v4', 'M8 10h3M8 12.5h6'],
  fullscreen: ['M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'],
  play: ['M7 5l12 7-12 7V5Z'],
  download: ['M12 4v11M7 10l5 5 5-5M5 20h14'],
  keyboard: ['M3 6h18v12H3z', 'M7 10h1M11 10h1M15 10h1M7 14h10'],
  back: ['M15 5l-7 7 7 7'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  check: ['M5 12.5l4.5 4.5L19 7'],
  x: ['M6 6l12 12M18 6 6 18'],
  dot: ['circle:12,12,4'],
  bolt: ['M13 3 5 14h6l-1 7 8-11h-6l1-7Z'],
  pause: ['M8 5v14M16 5v14'],
  clock: ['circle:12,12,8', 'M12 8v4l3 2'],
  cube: ['M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z', 'M4 7.5 12 12l8-4.5M12 12v9'],
  bars: ['M4 4h16M4 20h16', 'M7 4v16M11 4v16M15 4v16M19 4v16'],
};

export function icon(name, extra = {}) {
  const parts = ICONS[name] || ICONS.dot;
  const node = svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', ...extra });
  for (const part of parts) {
    if (part.startsWith('circle:')) {
      const [cx, cy, r] = part.slice(7).split(',');
      node.append(svg('circle', { cx, cy, r }));
    } else {
      node.append(svg('path', { d: part }));
    }
  }
  return node;
}

/** The MicroJail mark: four separate walls around a core. */
export function brandMark(cls = 'brand-mark') {
  return svg('svg', { class: cls, viewBox: '0 0 32 32', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'aria-hidden': 'true' },
    svg('path', { d: 'M8 4h16' }), svg('path', { d: 'M28 8v16' }), svg('path', { d: 'M24 28H8' }), svg('path', { d: 'M4 24V8' }),
    svg('circle', { cx: 16, cy: 16, r: 3.4, fill: 'currentColor', stroke: 'none' }));
}
