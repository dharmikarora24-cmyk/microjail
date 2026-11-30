// arch.js: the "How it works" journey. Scroll progress (0..1) drives one
// cell that builds itself wall by wall, in the same order the engine does:
// command -> cgroup -> network -> namespaces + chroot -> running -> cleanup.

import * as THREE from '../../vendor/three/three.module.js';
import { Cell, H } from './cell.js';
import { floorGrid, glowTexture, makeLabel } from './assets.js';
import { colors, onTheme } from '../palette.js';
import { clamp01, damp } from '../motion.js';

export const STEPS = 6;

export function createArchScene(stage, el) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1.3, 0.1, 60);
  const cell = new Cell({ tier: stage.tier, labels: true, pids: 64 });
  cell.manual = true;
  if (cell.limitLabel) cell.limitLabel.sprite.visible = false; // keeps the story uncluttered
  cell.spawn = 99;
  scene.add(cell.group);
  const grid = floorGrid(30, 0.25, 1.2, 4.2);
  scene.add(grid);

  // Host end of the veth cable
  const hostNode = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.9, 0.34).translate(0, 0.45, 0), new THREE.MeshBasicMaterial({ transparent: true }));
  const hostEdges = new THREE.LineSegments(new THREE.EdgesGeometry(hostNode.geometry), new THREE.LineBasicMaterial({ transparent: true }));
  const hostGroup = new THREE.Group();
  hostGroup.add(hostNode, hostEdges);
  hostGroup.position.set(-2.1, 0, -0.3);
  const hostLabel = makeLabel('host', 'veth0 + NAT', { height: 0.07 });
  hostLabel.sprite.position.set(0, 1.1, 0);
  hostGroup.add(hostLabel.sprite);
  scene.add(hostGroup);

  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.5, 0.25, 0), new THREE.Vector3(-1.3, 0.55, -0.15), new THREE.Vector3(-1.93, 0.35, -0.3));
  const cableGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(40));
  const cable = new THREE.Line(cableGeo, new THREE.LineBasicMaterial({ transparent: true }));
  const packet = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  packet.scale.setScalar(0.14);
  scene.add(cable, packet);

  // The command line floating above, step 1
  const cmdLabel = makeLabel('sudo ./microjail run -- /bin/sh', '', { height: 0.075 });
  cmdLabel.sprite.position.set(0, H + 0.45, 0);
  scene.add(cmdLabel.sprite);

  function theme(c) {
    cell.setTheme(c);
    grid.material.uniforms.uColor.value.set(c.hairline);
    grid.material.uniforms.uAlpha.value = c.theme === 'light' ? 0.8 : 0.55;
    hostNode.material.color.set(c.surface2);
    hostEdges.material.color.set(c.life);
    cable.material.color.set(c.life);
    packet.material.color.set(c.life);
    packet.material.blending = c.theme === 'light' ? THREE.NormalBlending : THREE.AdditiveBlending;
    packet.material.needsUpdate = true;
    hostLabel.setColor(c.ink, c.inkDim);
    cmdLabel.setColor(c.life, c.inkDim);
  }
  theme(colors());
  const offTheme = onTheme(theme);

  let progress = 0, shown = 0, time = 0, burstDone = false;

  const view = {
    el, scene, camera,
    update(dt) {
      time += dt;
      shown = damp(shown, progress, 5, dt);
      const x = shown * STEPS; // 0..6

      const wallIn = (start) => clamp01((x - start) * 1.8);
      const cleanup = clamp01((x - 5.1) * 2.2);
      cell.buildT[2] = wallIn(1) * (1 - cleanup);        // Resources (cgroup)
      cell.buildT[3] = wallIn(2) * (1 - cleanup);        // Network (veth)
      cell.buildT[0] = wallIn(3) * (1 - cleanup);        // Sight (namespaces)
      cell.buildT[1] = wallIn(3.35) * (1 - cleanup);     // Files (chroot)
      cell.coreT = clamp01(x * 1.6) * (1 - clamp01((x - 5.15) * 2.5));

      const running = x > 4 && x < 5.3;
      cell.setRaw(running
        ? { fill: 0.4 + Math.sin(time * 0.9) * 0.07, peak: 0.5, cpu: 0.6 + Math.sin(time * 1.7) * 0.2, pids: 12, status: 'running' }
        : { fill: x > 5.3 ? 0 : 0, peak: 0, cpu: x > 0.5 && x < 5.2 ? 0.25 : 0, pids: x > 4 && x < 5.3 ? 12 : 0, status: 'running' });

      if (x > 5.15 && !burstDone) { cell.emitBurst(false); burstDone = true; }
      if (x < 5.0) burstDone = false;

      const step = Math.min(STEPS - 1, Math.floor(x));
      cell.highlight(step === 1 ? 2 : step === 2 ? 3 : step === 3 ? (x % 1 < 0.5 ? 0 : 1) : -1);

      const cableIn = clamp01((x - 2.2) * 1.5) * (1 - cleanup);
      cable.geometry.setDrawRange(0, Math.floor(41 * cableIn));
      cable.material.opacity = cableIn;
      hostNode.material.opacity = 0.9 * clamp01((x - 1.8) * 2);
      hostEdges.material.opacity = clamp01((x - 1.8) * 2);
      hostLabel.sprite.material.opacity = clamp01((x - 1.9) * 2);
      packet.visible = cableIn > 0.98 && stage.tier.glow;
      if (packet.visible) {
        const t = (time * 0.4) % 1;
        curve.getPoint(t, packet.position);
        packet.material.opacity = Math.sin(t * Math.PI);
      }
      cmdLabel.sprite.material.opacity = 1 - clamp01((x - 1.2) * 2);

      cell.update(dt, time);

      // Camera glides around the cell as the story moves on
      const aspect = camera.aspect || 1.3;
      const theta = 0.35 + shown * 1.9;
      const phi = 1.12 - Math.sin(shown * Math.PI) * 0.18;
      const r = (aspect < 1 ? 7.2 : 6.2) + (x > 5 ? (x - 5) * 0.6 : 0);
      const tx = x > 1.8 && x < 5.2 ? -0.5 : 0;
      camera.position.set(tx + r * Math.sin(phi) * Math.sin(theta), H * 0.55 + r * Math.cos(phi), r * Math.sin(phi) * Math.cos(theta));
      camera.lookAt(tx, H * 0.48, 0);
    },
    setTier(t) { cell.setTier(t); },
    dispose() {
      offTheme();
      cell.dispose();
      hostLabel.dispose();
      cmdLabel.dispose();
      for (const o of [grid, hostNode, hostEdges, cable]) { o.geometry.dispose(); o.material.dispose(); }
      packet.material.dispose();
    },
  };
  const remove = stage.add(view);
  return { setProgress(p) { progress = clamp01(p); }, remove };
}
