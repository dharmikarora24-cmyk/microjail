// host.js: the panorama at the top of the dashboard. The host machine is a
// monolith in the middle; every jail is a cell on an arc in front of it,
// joined to the host by its veth cable. Packets travel along the cable when
// the jail has an IP. NAT is the beacon on top of the host.

import * as THREE from '../../vendor/three/three.module.js';
import { Cell } from './cell.js';
import { floorGrid, glowTexture, makeLabel, squareLoop } from './assets.js';
import { colors, onTheme } from '../palette.js';
import { damp, reducedMotion } from '../motion.js';
import { programName, statePhrase, band } from '../format.js';

const MONO_VS = /* glsl */ `
  varying vec2 vUv; varying vec3 vN;
  void main() { vUv = uv; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const MONO_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uBase; uniform vec3 uLine; uniform float uPulse;
  varying vec2 vUv; varying vec3 vN;
  void main() {
    float stripes = step(0.93, fract(vUv.y * 26.0 - uTime * 0.35));
    float edge = step(0.46, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)));
    float side = 0.8 + 0.2 * abs(vN.x) + 0.15 * vN.y;
    vec3 col = uBase * side + uLine * (stripes * 0.38 * uPulse + edge * 0.35);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

const CELL_SCALE = 0.62;
const CABLE_POINTS = 36;

export class HostScene {
  constructor(stage, el) {
    this.stage = stage;
    this.el = el;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 2, 0.1, 100);
    this.items = new Map(); // id -> item
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.time = 0;
    this.pulse = 1;
    this.pulseT = 1;
    this.connection = 'connecting';
    this.leftPad = 0.42;

    const c = colors();
    this.grid = floorGrid(60, 0.5, 2.5, 11);
    this.scene.add(this.grid);

    // Host monolith
    this.monoMat = new THREE.ShaderMaterial({
      vertexShader: MONO_VS, fragmentShader: MONO_FS,
      uniforms: { uTime: { value: 0 }, uBase: { value: new THREE.Color() }, uLine: { value: new THREE.Color() }, uPulse: { value: 1 } },
    });
    const monoGeo = new THREE.BoxGeometry(0.62, 2.5, 0.62).translate(0, 1.25, 0);
    this.monolith = new THREE.Mesh(monoGeo, this.monoMat);
    this.monoEdges = new THREE.LineSegments(new THREE.EdgesGeometry(monoGeo), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.8 }));
    this.scene.add(this.monolith, this.monoEdges);

    // NAT beacon
    this.nat = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), new THREE.MeshBasicMaterial({ wireframe: true }));
    this.nat.position.y = 2.82;
    this.natGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.natGlow.scale.setScalar(0.6);
    this.natGlow.position.copy(this.nat.position);
    const upGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 2.94, 0), new THREE.Vector3(0, 4.2, 0)]);
    this.uplink = new THREE.Line(upGeo, new THREE.LineDashedMaterial({ dashSize: 0.06, gapSize: 0.05, transparent: true, opacity: 0.6 }));
    this.uplink.computeLineDistances();
    this.scene.add(this.nat, this.natGlow, this.uplink);

    this.hostLabel = makeLabel('host', 'this computer (host)', { height: 0.2 });
    this.hostLabel.sprite.position.set(0.5, 2.3, 0.4);
    this.hostLabel.sprite.center.set(0, 0.5);
    this.natLabel = makeLabel('NAT', 'internet gateway', { height: 0.15 });
    this.natLabel.sprite.position.set(0.3, 2.84, 0);
    this.natLabel.sprite.center.set(0, 0.5);
    this.scene.add(this.hostLabel.sprite, this.natLabel.sprite);

    // Empty bay (shown when no jails run)
    this.bay = new THREE.LineLoop(squareLoop(0.32, 0.005), new THREE.LineDashedMaterial({ dashSize: 0.05, gapSize: 0.04, transparent: true, opacity: 0.6 }));
    this.bay.computeLineDistances();
    this.bay.position.set(0, 0, 2.0);
    this.scene.add(this.bay);

    this.applyTheme(c);
    this.offTheme = onTheme((cc) => this.applyTheme(cc));

    this.onPointer = (e) => {
      this.pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', this.onPointer, { passive: true });

    this.remove = stage.add({
      el, scene: this.scene, camera: this.camera,
      update: (dt) => this.update(dt),
      beforeRender: (w, h) => this.frame(w, h),
      setTier: (t) => { for (const it of this.items.values()) it.cell.setTier(t); },
      dispose: () => this.dispose(),
    });
  }

  applyTheme(c) {
    this.palette = { life: new THREE.Color(c.life), kill: new THREE.Color(c.kill), dim: new THREE.Color(c.inkDim), hair: new THREE.Color(c.hairline), light: c.theme === 'light' };
    this.grid.material.uniforms.uColor.value.set(c.hairline);
    this.grid.material.uniforms.uAlpha.value = c.theme === 'light' ? 0.85 : 0.6;
    this.monoMat.uniforms.uBase.value.set(c.theme === 'light' ? c.surface2 : c.surface);
    this.monoMat.uniforms.uLine.value.set(c.life);
    this.monoEdges.material.color.set(c.life);
    this.nat.material.color.set(c.life);
    this.natGlow.material.color.set(c.life);
    this.natGlow.material.blending = c.theme === 'light' ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.natGlow.material.needsUpdate = true;
    this.uplink.material.color.set(c.inkDim);
    this.bay.material.color.set(c.inkDim);
    this.hostLabel.setColor(c.ink, c.inkDim);
    this.natLabel.setColor(c.inkDim, c.inkDim);
    for (const it of this.items.values()) { it.cell.setTheme(c); this.paintLabel(it); }
  }

  /** Plain-English label: the program, then the jail's ID and what is happening to it. */
  paintLabel(it) {
    const j = it.jail;
    if (!j) return;
    it.label.set(programName(j.command), `${j.id} \u00b7 ${statePhrase(j)}`);
    const c = colors();
    const b = j.status === 'killed' ? 'kill' : j.status === 'running' ? band(j.memRatio) : 'ok';
    it.label.setColor(c.ink, b === 'kill' ? c.kill : b === 'warn' ? c.warn : c.inkDim);
  }

  setHost(host) { this.hostLabel.set(host.hostname || 'host', 'this computer (host)'); }

  setConnection(state) {
    this.connection = state;
    this.pulseT = state === 'offline' ? 0.05 : state === 'stale' ? 0.35 : 1;
  }

  /** Sync the cells with the jail list. `initial` = first load (no build animation). */
  setJails(jails, initial = false) {
    const ids = new Set(jails.map((j) => j.id));
    jails.forEach((j, order) => {
      let it = this.items.get(j.id);
      if (!it) {
        it = this.addItem(j);
        if (!initial && !reducedMotion()) it.cell.materialize();
        else it.cell.spawn = 99;
      }
      it.jail = j;
      it.order = order; // same left-to-right order as the cards
      it.cell.setData(j);
      this.paintLabel(it);
    });
    for (const [id, it] of this.items) {
      if (!ids.has(id) && !it.leaving) {
        it.leaving = true;
        it.cell.dissolve(() => this.removeItem(id));
      }
    }
    this.layout();
  }

  addItem(j) {
    const holder = new THREE.Group();
    const cell = new Cell({ tier: this.stage.tier, pids: j.effective.pids });
    cell.group.scale.setScalar(CELL_SCALE);
    holder.add(cell.group);
    const label = makeLabel(programName(j.command), j.id, { height: 0.15, align: 'center' });
    label.sprite.position.set(0, -0.04, 0.5);
    label.sprite.center.set(0.5, 1);
    const c = colors();
    label.setColor(c.ink, c.inkDim);
    holder.add(label.sprite);

    const pos = new Float32Array(CABLE_POINTS * 3);
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const cable = new THREE.Line(cableGeo, new THREE.LineDashedMaterial({ dashSize: 0.05, gapSize: 0.0001, transparent: true, opacity: 0.8 }));
    cable.frustumCulled = false;
    const packets = [];
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.scale.setScalar(0.12);
      packets.push(s);
      this.scene.add(s);
    }
    this.scene.add(holder, cable);
    const it = { id: j.id, jail: j, holder, cell, label, cable, packets, pos: new THREE.Vector3(0, 0, 2.2), target: new THREE.Vector3(), leaving: false, cableKill: 0, curve: new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()) };
    holder.position.copy(it.pos);
    this.items.set(j.id, it);
    return it;
  }

  removeItem(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.scene.remove(it.holder, it.cable, ...it.packets);
    it.cell.dispose();
    it.label.dispose();
    it.cable.geometry.dispose();
    it.cable.material.dispose();
    for (const p of it.packets) p.material.dispose();
    this.items.delete(id);
    this.layout();
  }

  layout() {
    const list = [...this.items.values()].filter((it) => !it.leaving).sort((a, b) => a.order - b.order);
    const n = list.length;
    this.radius = 2.3 + Math.max(0, n - 4) * 0.25;
    const spread = n <= 1 ? 0 : Math.min(Math.PI * 0.95, (n - 1) * 0.55);
    this.spread = spread;
    list.forEach((it, i) => {
      const a = n <= 1 ? 0.0 : -spread / 2 + (spread * i) / (n - 1);
      it.target.set(Math.sin(a) * this.radius, 0, Math.cos(a) * this.radius);
      if (it.pos.lengthSq() === 0 || it.fresh === undefined) { it.pos.copy(it.target); it.fresh = false; }
      // Alternate label heights so neighbouring labels never overlap.
      it.label.sprite.position.y = i % 2 ? -0.42 : -0.04;
    });
    this.bay.visible = n === 0;
  }

  kill(id) {
    const it = this.items.get(id);
    if (it) { it.cell.kill(); it.cableKill = 1; }
  }
  throttle(id) { const it = this.items.get(id); if (it) it.cell.throttle(); }
  pidsMax(id) { const it = this.items.get(id); if (it) it.cell.pidsMax(); }

  update(dt) {
    this.time += dt;
    const P = this.palette;
    const flicker = this.connection === 'stale' ? 0.6 + 0.4 * Math.sin(this.time * 9) * Math.sin(this.time * 2.3) : 1;
    this.pulse = damp(this.pulse, this.pulseT, 3, dt);
    this.monoMat.uniforms.uTime.value = this.time;
    this.monoMat.uniforms.uPulse.value = this.pulse * flicker;
    this.monoEdges.material.opacity = 0.25 + 0.6 * this.pulse * flicker;
    this.nat.rotation.y += dt * 0.8;
    this.natGlow.material.opacity = 0.75 * this.pulse * flicker;
    this.bay.material.opacity = 0.35 + 0.3 * Math.sin(this.time * 2);

    for (const it of this.items.values()) {
      it.pos.x = damp(it.pos.x, it.target.x, 3, dt);
      it.pos.z = damp(it.pos.z, it.target.z, 3, dt);
      it.holder.position.copy(it.pos);
      it.holder.rotation.y = Math.atan2(it.pos.x, it.pos.z) * 0.6;
      it.cell.update(dt, this.time);
      it.label.sprite.material.opacity = it.leaving ? 0 : 1;

      // Cable from the cell's base to the host's base
      const start = it.curve.v0.set(it.pos.x, 0.03, it.pos.z);
      const dir = new THREE.Vector3(it.pos.x, 0, it.pos.z).normalize();
      const end = it.curve.v2.set(dir.x * 0.34, 0.06, dir.z * 0.34);
      it.curve.v1.set((start.x + end.x) / 2, 0.32, (start.z + end.z) / 2);
      const arr = it.cable.geometry.attributes.position.array;
      const p = new THREE.Vector3();
      for (let i = 0; i < CABLE_POINTS; i++) {
        it.curve.getPoint(i / (CABLE_POINTS - 1), p);
        arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z;
      }
      it.cable.geometry.attributes.position.needsUpdate = true;
      it.cable.computeLineDistances();
      const hasIp = !!it.jail.ip && it.jail.status === 'running';
      it.cableKill = damp(it.cableKill, 0, 0.8, dt);
      it.cable.material.color.copy(hasIp ? P.life : P.dim).lerp(P.kill, Math.min(1, it.cableKill * 1.5));
      it.cable.material.gapSize = hasIp ? 0.0001 : 0.04;
      it.cable.material.opacity = it.leaving ? 0 : hasIp ? 0.85 : 0.45;
      it.packets.forEach((s, k) => {
        const show = hasIp && !it.leaving && P && this.stage.tier.glow;
        s.visible = show;
        if (!show) return;
        const t = (this.time * 0.32 + k / 3) % 1;
        it.curve.getPoint(1 - t, s.position);
        s.material.color.copy(P.life);
        s.material.opacity = Math.sin(t * Math.PI) * this.pulse;
      });
    }
  }

  /** Aspect-aware framing: everything fits from 4:3 projectors to ultrawide. */
  frame(w, h) {
    const cam = this.camera;
    const aspect = w / h;
    this.pointer.x = damp(this.pointer.x, this.pointer.tx, 2, 1 / 60);
    this.pointer.y = damp(this.pointer.y, this.pointer.ty, 2, 1 / 60);
    const n = [...this.items.values()].filter((i) => !i.leaving).length;
    const halfW = (n <= 1 ? 1.0 : this.radius * Math.sin(this.spread / 2) + 0.75) + 0.2;
    const halfH = 2.35;
    const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    // When there's room on the left, leave it for the headline text.
    const pad = aspect > 1.25 ? this.leftPad : 0;
    const usable = aspect * (1 - pad);
    const dist = Math.max(halfW / (tanV * usable), halfH / tanV) * 1.08;
    const still = reducedMotion();
    const yaw = (still ? 0 : this.pointer.x * 0.1) + (still ? 0 : Math.sin(this.time * 0.08) * 0.05);
    const pitch = 0.36 + (still ? 0 : this.pointer.y * 0.04);
    const target = new THREE.Vector3(0, 0.95, this.radius * 0.5); // room below the arc for the labels
    cam.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    cam.lookAt(target);
    if (pad > 0) cam.setViewOffset(w, h, -w * pad * 0.5, 0, w, h);
    else cam.clearViewOffset();
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
  }

  dispose() {
    window.removeEventListener('pointermove', this.onPointer);
    this.offTheme();
    for (const id of [...this.items.keys()]) this.removeItem(id);
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    this.hostLabel.dispose();
    this.natLabel.dispose();
  }

  destroy() { this.remove(); }
}
