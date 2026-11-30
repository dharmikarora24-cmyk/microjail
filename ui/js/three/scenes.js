// scenes.js: the per-card cell view and the orbitable detail view.

import * as THREE from '../../vendor/three/three.module.js';
import { Cell, H } from './cell.js';
import { floorGrid } from './assets.js';
import { Orbit } from './orbit.js';
import { colors, onTheme } from '../palette.js';
import { reducedMotion } from '../motion.js';

function themeFloor(grid, c) {
  grid.material.uniforms.uColor.value.set(c.hairline);
  grid.material.uniforms.uAlpha.value = c.theme === 'light' ? 0.8 : 0.55;
}

/** A cell inside a jail card. The camera sways gently and leans toward the pointer. */
export function createCardScene(stage, el, jail) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1.6, 0.1, 50);
  const cell = new Cell({ tier: stage.tier, pids: jail.effective.pids });
  scene.add(cell.group);
  const grid = floorGrid(10, 0.25, 0.6, 2.4);
  scene.add(grid);
  const clearColor = new THREE.Color(colors().surface);
  themeFloor(grid, colors());
  const offTheme = onTheme((c) => { cell.setTheme(c); clearColor.set(c.surface); themeFloor(grid, c); });

  const seed = Math.random() * 10;
  let lean = 0, leanT = 0;
  const onMove = (e) => {
    const r = el.getBoundingClientRect();
    leanT = ((e.clientX - r.left) / r.width - 0.5) * 2;
  };
  const onLeave = () => { leanT = 0; };
  const card = el.closest('.card') || el;
  card.addEventListener('pointermove', onMove);
  card.addEventListener('pointerleave', onLeave);

  let time = 0;
  const view = {
    el, scene, camera, clearColor,
    update(dt) {
      time += dt;
      cell.update(dt, time);
      lean += (leanT - lean) * (1 - Math.exp(-4 * dt));
      const sway = reducedMotion() ? 0 : Math.sin(time * 0.22 + seed) * 0.16;
      const theta = 0.62 + sway + lean * 0.35;
      const aspect = camera.aspect || 1.6;
      const r = aspect < 1.2 ? 3.8 : 3.05;
      camera.position.set(Math.sin(theta) * r, 1.45, Math.cos(theta) * r);
      const shake = cell.shake * 0.04;
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.lookAt(0, H * 0.5, 0);
    },
    setTier(t) { cell.setTier(t); },
    dispose() {
      offTheme();
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerleave', onLeave);
      cell.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
    },
  };
  const remove = stage.add(view);
  return { cell, remove };
}

/** The big cell on the detail page: drag to orbit, hover a wall to learn what it does. */
export function createDetailScene(stage, el, jail, { onHover } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1.2, 0.1, 60);
  const cell = new Cell({ tier: stage.tier, labels: true, pids: jail.effective.pids });
  scene.add(cell.group);
  const grid = floorGrid(24, 0.25, 1.2, 5);
  scene.add(grid);
  themeFloor(grid, colors());
  const offTheme = onTheme((c) => { cell.setTheme(c); themeFloor(grid, c); });

  el.tabIndex = 0;
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Interactive 3D view of the jail. Drag or use the arrow keys to rotate. Double-click to reset.');
  el.classList.add('interactive');
  const orbit = new Orbit(el, { radius: 3.6, target: [0, H * 0.5, 0] });

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovered = -1;
  const meshes = cell.wallMeshes();
  const onMove = (e) => {
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(meshes, false).find((h) => h.object.parent.visible);
    const idx = hit ? meshes.indexOf(hit.object) : -1;
    if (idx !== hovered) {
      hovered = idx;
      cell.highlight(idx);
      if (onHover) onHover(idx);
    }
  };
  const onLeave = () => { if (hovered !== -1) { hovered = -1; cell.highlight(-1); if (onHover) onHover(-1); } };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerleave', onLeave);

  let time = 0;
  const view = {
    el, scene, camera,
    update(dt) {
      time += dt;
      cell.update(dt, time);
      const a = camera.aspect || 1;
      orbit.radius = Math.max(4.0, 4.4 / a); // fit the cell and its labels at any aspect ratio
      orbit.update(dt, camera, !reducedMotion());
      const shake = cell.shake * 0.06;
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
    },
    setTier(t) { cell.setTier(t); },
    dispose() {
      offTheme();
      orbit.dispose();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      cell.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
    },
  };
  const remove = stage.add(view);
  return { cell, remove, highlight: (i) => cell.highlight(i) };
}
