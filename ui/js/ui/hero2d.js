// hero2d.js: the host panorama without WebGL. A live SVG drawing of the
// host and its jails (memory level, status, network cable), so the 2D mode
// tells the same story as the 3D one instead of showing an empty space.
// All text is set with textContent (SVG <text>), never parsed as markup.

import { svg, setText } from '../dom.js';
import { band } from '../format.js';

const W = 640, H = 300;
const CELL = 54;
const BASE_Y = 250;
const HOST = { x: 566, w: 46, top: 40 };

export function createHero2D(container) {
  const cables = svg('g', { class: 'h2-cables' });
  const cells = svg('g', { class: 'h2-cells' });
  const hostLabel = svg('text', { class: 'h2-host-label', x: HOST.x - 10, y: HOST.top + 12, 'text-anchor': 'end' });
  const stripes = svg('g', { class: 'h2-stripes' });
  for (let y = HOST.top + 14; y < BASE_Y - 6; y += 14) stripes.append(svg('line', { x1: HOST.x + 8, x2: HOST.x + HOST.w - 8, y1: y, y2: y }));
  const root = svg('svg', { class: 'hero2d', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMaxYMax meet', 'aria-hidden': 'true' },
    svg('line', { class: 'h2-floor', x1: 0, x2: W, y1: BASE_Y, y2: BASE_Y }),
    cables,
    svg('rect', { class: 'h2-host', x: HOST.x, y: HOST.top, width: HOST.w, height: BASE_Y - HOST.top, rx: 3 }),
    stripes,
    svg('path', { class: 'h2-nat', d: `M${HOST.x + HOST.w / 2} ${HOST.top - 30} l8 8 -8 8 -8 -8z` }),
    hostLabel,
    cells);
  container.append(root);
  const items = new Map();

  function cellNode(j) {
    const liquid = svg('rect', { class: 'h2-liquid', x: 2, width: CELL - 4, y: CELL - 2, height: 0 });
    const peak = svg('line', { class: 'h2-peak', x1: 0, x2: CELL, y1: CELL, y2: CELL });
    const box = svg('rect', { class: 'h2-box', x: 0, y: 0, width: CELL, height: CELL, rx: 3 });
    const cross = svg('path', { class: 'h2-cross', d: `M12 12 L${CELL - 12} ${CELL - 12} M${CELL - 12} 12 L12 ${CELL - 12}` });
    const core = svg('circle', { class: 'h2-core', cx: CELL / 2, cy: CELL / 2, r: 5 });
    const label = svg('text', { class: 'h2-label', x: CELL / 2, y: CELL + 16, 'text-anchor': 'middle' });
    const g = svg('g', { class: 'h2-cell' }, liquid, peak, box, core, cross, label);
    const cable = svg('path', { class: 'h2-cable' });
    cells.append(g);
    cables.append(cable);
    return { g, liquid, peak, label, cable };
  }

  return {
    update(state) {
      setText(hostLabel, state.host.hostname);
      const seen = new Set();
      const n = state.jails.length;
      const span = Math.min(330, Math.max(0, (n - 1) * 70));
      state.jails.forEach((j, i) => {
        seen.add(j.id);
        let it = items.get(j.id);
        if (!it) { it = cellNode(j); items.set(j.id, it); }
        const x = (n <= 1 ? 330 : 330 - span / 2 + (span * i) / (n - 1)) - CELL / 2;
        const y = BASE_Y - CELL - 26;
        it.g.setAttribute('transform', `translate(${x.toFixed(1)} ${y})`);
        it.g.dataset.status = j.status;
        it.g.dataset.band = j.status === 'killed' ? 'kill' : band(j.memRatio);
        const level = Math.min(1, j.memRatio) * (CELL - 4);
        it.liquid.setAttribute('y', (CELL - 2 - level).toFixed(1));
        it.liquid.setAttribute('height', level.toFixed(1));
        const py = CELL - Math.min(1, j.peakRatio) * CELL;
        it.peak.setAttribute('y1', py.toFixed(1));
        it.peak.setAttribute('y2', py.toFixed(1));
        setText(it.label, j.id);
        // Cables arc over the cells to the host, so they never cross the labels.
        const sx = x + CELL / 2, sy = y, ex = HOST.x, ey = y + CELL / 2;
        it.cable.setAttribute('d', `M${sx.toFixed(1)} ${sy} Q ${((sx + ex) / 2).toFixed(1)} ${(y - 70 + i * 6).toFixed(1)} ${ex} ${ey.toFixed(1)}`);
        it.cable.dataset.on = j.ip && j.status === 'running' ? '1' : '0';
      });
      for (const [id, it] of items) if (!seen.has(id)) { it.g.remove(); it.cable.remove(); items.delete(id); }
    },
    destroy() { root.remove(); },
  };
}
