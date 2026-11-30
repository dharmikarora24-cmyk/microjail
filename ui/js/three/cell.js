// cell.js: the containment cell, the 3D picture of one jail.
//
// Data -> physics mapping (every visual encodes a real number):
//   memory used / limit   -> liquid level rising toward the ceiling (the limit)
//   memory peak           -> dashed high-water line on the glass
//   CPU used / limit      -> spin speed and brightness of the orbital ring
//   throttling happened   -> the ring stutters (the kernel pausing the program)
//   processes / 64        -> lit slots in the ring of 64 lights
//   PID limit hit         -> the slot ring pulses
//   status                -> running: core breathes; exited: grey and still;
//                            killed: core shattered, glass cracked and red
// The four walls are the four Linux features: Sight (namespaces), Files
// (chroot), Resources (cgroups v2), Network (veth + NAT).

import * as THREE from '../../vendor/three/three.module.js';
import { glowTexture, makeLabel, squareLoop } from './assets.js';
import { damp, clamp01, easeOutCubic } from '../motion.js';
import { colors } from '../palette.js';

export const W = 1, H = 1.25;
export const WALLS = [
  { key: 'sight', name: 'Sight', tech: 'Namespaces', desc: 'Its own PID, mount, hostname, IPC and network view. It sees itself as process 1.', pos: [0, 0, 0.5], rot: 0 },
  { key: 'files', name: 'Files', tech: 'chroot', desc: 'A small folder becomes its /. Host files are out of reach.', pos: [0.5, 0, 0], rot: Math.PI / 2 },
  { key: 'resources', name: 'Resources', tech: 'cgroups v2', desc: 'Memory, CPU and process limits, enforced by the kernel.', pos: [0, 0, -0.5], rot: Math.PI },
  { key: 'network', name: 'Network', tech: 'veth + NAT', desc: 'One virtual cable to the host, NAT to reach the outside.', pos: [-0.5, 0, 0], rot: -Math.PI / 2 },
];

/* ---------- Shaders ---------- */
const GLASS_VS = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const GLASS_FS = /* glsl */ `
  uniform vec3 uColor; uniform vec3 uTint; uniform float uTintAmt; uniform float uOpacity;
  uniform float uHi; uniform float uTime;
  varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  void main() {
    vec3 V = normalize(cameraPosition - vW);
    float f = 1.0 - abs(dot(normalize(vN), V));
    float rim = f * f;
    vec2 g = abs(fract(vUv * vec2(8.0, 10.0)) - 0.5);
    float grid = step(0.47, max(g.x, g.y));
    float band = exp(-pow((fract(vUv.y - uTime * 0.12) - 0.5) * 16.0, 2.0));
    vec3 col = mix(uColor, uTint, uTintAmt);
    float a = 0.05 + rim * 0.30 + grid * 0.045 + band * 0.05 + uHi * 0.22;
    gl_FragColor = vec4(col * (1.0 + uHi * 0.5), a * uOpacity);
    #include <colorspace_fragment>
  }`;
const LIQ_VS = /* glsl */ `
  uniform float uTime; uniform float uAmp; uniform float uScaleY;
  varying float vY; varying float vWave; varying vec3 vN; varying vec3 vW;
  void main() {
    vec3 p = position;
    float w = 0.0;
    if (p.y > 0.999) {
      w = sin(p.x * 9.0 + uTime * 2.2) * 0.5 + sin(p.z * 11.0 - uTime * 1.7) * 0.35 + sin((p.x + p.z) * 17.0 + uTime * 3.3) * 0.15;
      p.y += w * uAmp / max(uScaleY, 0.001);
    }
    // Shade from the height BEFORE the waves move it, so wave troughs never look like dark holes.
    vY = position.y;
    vWave = w;
    vec4 w4 = modelMatrix * vec4(p, 1.0);
    vW = w4.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w4;
  }`;
const LIQ_FS = /* glsl */ `
  uniform vec3 uColor; uniform vec3 uDeep; uniform float uOpacity;
  varying float vY; varying float vWave; varying vec3 vN; varying vec3 vW;
  void main() {
    vec3 V = normalize(cameraPosition - vW);
    float f = 1.0 - abs(dot(normalize(vN), V));
    float top = step(0.999, vY);                       // 1 on the surface, 0 on the sides
    vec3 col = mix(uDeep, uColor, 0.35 + 0.65 * vY);  // sides: darker at the bottom
    col = mix(col, uColor * (1.15 + vWave * 0.12), top); // surface: bright, gentle ripple highlights
    gl_FragColor = vec4(col, uOpacity * (0.55 + f * 0.3 + top * 0.25));
    #include <colorspace_fragment>
  }`;

/* ---------- Geometry shared by every cell ---------- */
const GEO = {};
function geo() {
  if (GEO.wall) return GEO;
  GEO.wall = new THREE.PlaneGeometry(W, H).translate(0, H / 2, 0);
  GEO.wallEdges = new THREE.EdgesGeometry(GEO.wall);
  GEO.ceiling = new THREE.PlaneGeometry(W, W).rotateX(-Math.PI / 2);
  GEO.limit = squareLoop(W / 2, 0);
  GEO.core = new THREE.IcosahedronGeometry(0.1, 1);
  GEO.ring = new THREE.TorusGeometry(0.27, 0.0065, 6, 120, Math.PI * 1.55);
  GEO.ring2 = new THREE.TorusGeometry(0.2, 0.004, 5, 90, Math.PI * 0.9);
  GEO.pid = new THREE.BoxGeometry(0.022, 0.022, 0.022);
  GEO.halo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  GEO.shock = new THREE.RingGeometry(0.94, 1, 72).rotateX(-Math.PI / 2);
  GEO.liquid = {};
  GEO.shared = new Set([GEO.wall, GEO.wallEdges, GEO.ceiling, GEO.limit, GEO.core, GEO.ring, GEO.ring2, GEO.pid, GEO.halo, GEO.shock]);
  return GEO;
}
function liquidGeo(seg) {
  const g = geo();
  if (!g.liquid[seg]) {
    g.liquid[seg] = new THREE.BoxGeometry(W * 0.94, 1, W * 0.94, seg, 1, seg).translate(0, 0.5, 0);
    g.shared.add(g.liquid[seg]);
  }
  return g.liquid[seg];
}
export const sharedGeometry = () => geo().shared;

function crackGeometry() {
  // Jagged lines radiating from an impact point on the front wall.
  const pts = [];
  const cx = (Math.random() - 0.5) * 0.3, cy = H * (0.45 + Math.random() * 0.25);
  const arms = 7;
  for (let a = 0; a < arms; a++) {
    let ang = (a / arms) * Math.PI * 2 + Math.random() * 0.5;
    let x = cx, y = cy;
    const len = 0.25 + Math.random() * 0.35;
    const steps = 5;
    for (let s = 0; s < steps; s++) {
      ang += (Math.random() - 0.5) * 0.7;
      const nx = Math.max(-0.49, Math.min(0.49, x + Math.cos(ang) * (len / steps)));
      const ny = Math.max(0.01, Math.min(H - 0.01, y + Math.sin(ang) * (len / steps)));
      pts.push(new THREE.Vector3(x, y, 0.004), new THREE.Vector3(nx, ny, 0.004));
      x = nx; y = ny;
    }
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

const tmpColor = new THREE.Color();
const dummy = new THREE.Object3D();

export class Cell {
  /**
   * @param {object} opts
   *   tier    quality tier from quality.js
   *   labels  show the wall name labels (detail and architecture views)
   *   pids    number of PID slots (the jail's process limit, max 128)
   */
  constructor({ tier, labels = false, pids = 64 } = {}) {
    const g = geo();
    this.tier = tier;
    this.labelsOn = labels;
    this.group = new THREE.Group();
    this.palette = null;

    // Smoothed values (current) and data targets.
    this.fill = 0; this.fillT = 0;
    this.peak = 0; this.peakT = 0;
    this.cpu = 0; this.cpuT = 0;
    this.pidCount = 0;
    this.pidLimit = Math.max(1, Math.min(128, pids));
    this.status = 'running';
    this.amp = 0.01;
    this.col = new THREE.Color('#46e0ec');
    this.tint = 0;
    this.dead = 0;
    this.grey = 0;
    this.build = [0, 0, 0, 0];
    this.buildT = [1, 1, 1, 1];
    this.core = 0; this.coreT = 1;
    this.spawn = 99;          // seconds since materialize() (99 = fully built)
    this.manual = false;      // architecture view drives the build by hand
    this.hi = -1;
    this.hiVals = [0, 0, 0, 0];
    this.throttleT = 0;
    this.pulseT = 0;
    this.shake = 0;
    this.killAnim = null;
    this.burst = null;
    this.ringAngle = 0;
    this.ring2Angle = 0;
    this.pidAngle = 0;
    this.time = 0;
    this.dissolving = null;

    // Walls
    this.walls = WALLS.map((def) => {
      const holder = new THREE.Group();
      holder.position.set(...def.pos);
      holder.rotation.y = def.rot;
      const mat = new THREE.ShaderMaterial({
        vertexShader: GLASS_VS, fragmentShader: GLASS_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uColor: { value: new THREE.Color() }, uTint: { value: new THREE.Color() }, uTintAmt: { value: 0 }, uOpacity: { value: 1 }, uHi: { value: 0 }, uTime: { value: 0 } },
      });
      const plane = new THREE.Mesh(g.wall, mat);
      plane.renderOrder = 3;
      plane.userData.wall = def.key;
      const edges = new THREE.LineSegments(g.wallEdges, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.75, depthWrite: false }));
      edges.renderOrder = 4;
      holder.add(plane, edges);
      holder.scale.y = 0.0001;
      this.group.add(holder);
      return { def, holder, plane, mat, edges };
    });

    // Cracks (shown once killed)
    this.cracks = new THREE.LineSegments(crackGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    this.cracks.renderOrder = 5;
    this.walls[0].holder.add(this.cracks);

    // Ceiling = the memory limit
    this.limitLine = new THREE.LineLoop(g.limit, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }));
    this.limitLine.position.y = H;
    this.limitLine.renderOrder = 4;
    this.ceilingFlash = new THREE.Mesh(g.ceiling, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.ceilingFlash.position.y = H;
    this.group.add(this.limitLine, this.ceilingFlash);

    // Peak memory (high-water line)
    const peakGeo = squareLoop(W / 2 + 0.004, 0);
    this.peakLine = new THREE.LineLoop(peakGeo, new THREE.LineDashedMaterial({ dashSize: 0.045, gapSize: 0.03, transparent: true, opacity: 0, depthWrite: false }));
    this.peakLine.computeLineDistances();
    this.peakLine.renderOrder = 4;
    this.group.add(this.peakLine);

    // Liquid = memory in use
    this.liqMat = new THREE.ShaderMaterial({
      vertexShader: LIQ_VS, fragmentShader: LIQ_FS, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uAmp: { value: 0.01 }, uScaleY: { value: 0.001 }, uColor: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uOpacity: { value: 0.85 } },
    });
    this.liquid = new THREE.Mesh(liquidGeo(tier.seg), this.liqMat);
    this.liquid.renderOrder = 1;
    this.liquid.position.y = 0.004;
    this.liquid.scale.y = 0.001;
    this.group.add(this.liquid);

    // Core = the program
    this.coreGroup = new THREE.Group();
    this.coreGroup.position.y = H * 0.5;
    this.coreMesh = new THREE.Mesh(g.core, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.coreGlow.scale.setScalar(0.62);
    this.coreGlow.renderOrder = 2;
    this.coreGroup.add(this.coreMesh, this.coreGlow);
    this.group.add(this.coreGroup);

    // CPU ring
    this.ringPivot = new THREE.Group();
    this.ringPivot.position.y = H * 0.5;
    this.ringPivot.rotation.set(1.2, 0.25, 0);
    this.ring = new THREE.Mesh(g.ring, new THREE.MeshBasicMaterial({ transparent: true }));
    this.ring2 = new THREE.Mesh(g.ring2, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6 }));
    this.ringPivot.add(this.ring, this.ring2);
    this.group.add(this.ringPivot);

    // PID slots
    this.pidRing = new THREE.Group();
    this.pidRing.position.y = H * 0.5;
    this.pidRing.rotation.x = 0.22;
    this.pids = new THREE.InstancedMesh(g.pid, new THREE.MeshBasicMaterial({ color: 0xffffff }), this.pidLimit);
    for (let i = 0; i < this.pidLimit; i++) {
      const a = (i / this.pidLimit) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 0.41, 0, Math.sin(a) * 0.41);
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      this.pids.setMatrixAt(i, dummy.matrix);
      this.pids.setColorAt(i, tmpColor.set(0x333333));
    }
    this.pidRing.add(this.pids);
    this.group.add(this.pidRing);
    this.pidDirty = true;

    // Floor halo
    this.halo = new THREE.Mesh(g.halo, new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.position.y = 0.002;
    this.halo.scale.setScalar(0.85);
    this.halo.renderOrder = 0;
    this.group.add(this.halo);

    // Shockwave (kill moment)
    this.shock = new THREE.Mesh(g.shock, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shock.position.y = 0.01;
    this.group.add(this.shock);

    // Labels
    this.labels = [];
    if (labels) {
      for (const w of this.walls) {
        const label = makeLabel(w.def.name, w.def.tech, { height: 0.075 });
        const n = new THREE.Vector3(...w.def.pos).normalize();
        label.sprite.position.set(w.def.pos[0] + n.x * 0.22, H * 0.82, w.def.pos[2] + n.z * 0.22);
        label.sprite.center.set(0.5, 0.5);
        this.group.add(label.sprite);
        this.labels.push(label);
      }
      this.limitLabel = makeLabel('Memory limit', '256 MB', { height: 0.06 });
      this.limitLabel.sprite.position.set(0, H + 0.2, 0);
      this.group.add(this.limitLabel.sprite);
    }

    this.setTier(tier);
    this.setTheme(colors());
  }

  setTier(tier) {
    this.tier = tier;
    this.coreGlow.visible = tier.glow;
    this.halo.visible = tier.glow;
    const lg = liquidGeo(tier.seg);
    if (this.liquid.geometry !== lg) this.liquid.geometry = lg;
  }

  setTheme(c) {
    const C = (h) => new THREE.Color(h);
    this.palette = { life: C(c.life), warn: C(c.warn), kill: C(c.kill), ink: C(c.ink), dim: C(c.inkDim), hair: C(c.hairline), void: C(c.void), surface: C(c.surface), light: c.theme === 'light' };
    for (const l of this.labels) l.setColor(c.ink, c.inkDim);
    if (this.limitLabel) this.limitLabel.setColor(c.inkDim, c.inkDim);
    this.halo.material.blending = this.palette.light ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.coreGlow.material.blending = this.palette.light ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.ceilingFlash.material.blending = this.palette.light ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.shock.material.blending = this.palette.light ? THREE.NormalBlending : THREE.AdditiveBlending;
    for (const m of [this.halo.material, this.coreGlow.material, this.ceilingFlash.material, this.shock.material]) m.needsUpdate = true;
    this.pidDirty = true;
  }

  /** Feed one validated jail from the store. */
  setData(j) {
    this.fillT = Math.max(0, j.memRatio);
    this.peakT = Math.max(0, j.peakRatio);
    this.cpuT = Math.max(0, j.cpuRatio);
    if (j.usage.pids !== this.pidCount) { this.pidCount = j.usage.pids; this.pidDirty = true; }
    const was = this.status;
    this.status = j.status;
    if (j.status === 'killed' && was !== 'killed' && !this.killAnim) {
      // Arrived already killed (page load): settled dead state, no replay.
      this.dead = 1; this.core = 0; this.coreT = 0;
    }
    if (j.status !== 'killed' && was === 'killed') { this.dead = 0; this.coreT = 1; }
    this.coreT = j.status === 'killed' ? 0 : 1;
    if (this.limitLabel) this.limitLabel.set('Memory limit', `${Math.round(j.effective.memory_bytes / 1048576)} MB`);
  }

  /** Manual data for the architecture view. */
  setRaw({ fill = 0, peak = 0, cpu = 0, pids = 0, status = 'running' }) {
    this.fillT = fill; this.peakT = peak; this.cpuT = cpu; this.status = status;
    if (pids !== this.pidCount) { this.pidCount = pids; this.pidDirty = true; }
  }

  materialize() {
    this.spawn = 0;
    this.build = [0, 0, 0, 0];
    this.core = 0;
  }

  dissolve(done) {
    this.dissolving = { t: 0, done };
    this.emitBurst(false);
  }

  kill() {
    this.killAnim = { t: 0 };
    this.status = 'killed';
    this.coreT = 0;
    this.shake = 1;
    this.cracks.geometry.dispose();
    this.cracks.geometry = crackGeometry();
    this.emitBurst(true);
  }

  throttle() { this.throttleT = 0.5; }
  pidsMax() { this.pulseT = 0.7; }
  highlight(i) { this.hi = i; }

  emitBurst(isKill) {
    if (this.burst) { this.group.remove(this.burst.points); this.burst.points.geometry.dispose(); this.burst.points.material.dispose(); }
    const n = isKill ? this.tier.shards : Math.round(this.tier.shards * 0.4);
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const dir = [r * Math.cos(th), u, r * Math.sin(th)];
      const rad = isKill ? 0.02 + Math.random() * 0.08 : Math.random() * 0.45;
      pos[i * 3] = dir[0] * rad; pos[i * 3 + 1] = (isKill ? H * 0.5 : Math.random() * H) + dir[1] * rad; pos[i * 3 + 2] = dir[2] * rad;
      const sp = isKill ? 0.6 + Math.random() * 1.4 : 0.15 + Math.random() * 0.25;
      vel[i * 3] = dir[0] * sp; vel[i * 3 + 1] = isKill ? dir[1] * sp + 0.6 : 0.35 + Math.random() * 0.4; vel[i * 3 + 2] = dir[2] * sp;
    }
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: isKill ? 0.032 : 0.022, map: glowTexture(), transparent: true, depthWrite: false,
      blending: this.palette && this.palette.light ? THREE.NormalBlending : THREE.AdditiveBlending,
      color: isKill ? this.palette.kill : this.col,
    });
    const points = new THREE.Points(gGeo, mat);
    points.renderOrder = 6;
    points.frustumCulled = false;
    this.group.add(points);
    this.burst = { points, vel, t: 0, life: isKill ? 2.2 : 1.1, gravity: isKill ? -2.6 : 0.4 };
  }

  update(dt, t) {
    const P = this.palette;
    this.time += dt;

    // Build / materialize / dissolve
    if (!this.manual) {
      if (this.dissolving) {
        this.dissolving.t += dt;
        const k = this.dissolving.t;
        for (let i = 0; i < 4; i++) this.buildT[i] = k > (3 - i) * 0.08 ? 0 : 1;
        this.coreT = 0;
        if (k > 0.95 && this.dissolving.done) { const d = this.dissolving.done; this.dissolving.done = null; d(); }
      } else if (this.spawn < 5) {
        this.spawn += dt;
        for (let i = 0; i < 4; i++) this.buildT[i] = this.spawn > i * 0.13 ? 1 : 0;
        if (this.spawn < 0.6) this.core = 0;
      }
    }
    for (let i = 0; i < 4; i++) {
      this.build[i] = this.manual ? this.buildT[i] : damp(this.build[i], this.buildT[i], 7, dt);
      const w = this.walls[i];
      w.holder.scale.y = Math.max(0.0001, easeOutCubic(clamp01(this.build[i])));
      w.holder.visible = this.build[i] > 0.002;
      this.hiVals[i] = damp(this.hiVals[i], i === this.hi ? 1 : 0, 8, dt);
      if (this.labels[i]) this.labels[i].sprite.material.opacity = clamp01(this.build[i] * 1.4) * (0.55 + 0.45 * this.hiVals[i] + (this.hi < 0 ? 0.45 : 0));
    }
    const built = Math.min(...this.build);
    const coreSpeed = this.coreT === 0 && this.status === 'killed' ? 26 : 5;
    this.core = this.manual ? this.coreT : damp(this.core, this.spawn < 0.6 ? 0 : this.coreT, coreSpeed, dt);

    // Smooth data
    this.fill = damp(this.fill, this.fillT, 2.2, dt);
    this.peak = damp(this.peak, Math.max(this.peakT, 0), 4, dt);
    this.cpu = damp(this.cpu, this.cpuT, 3, dt);

    const killed = this.status === 'killed';
    const exited = this.status === 'exited';
    this.dead = damp(this.dead, killed ? 1 : 0, 5, dt);
    this.grey = damp(this.grey, exited ? 1 : 0, 3, dt);

    // State colour: life -> warn at 70% -> kill at 90%
    const target = killed ? P.kill : this.fillT >= 0.9 ? P.kill : this.fillT >= 0.7 ? P.warn : P.life;
    this.col.lerp(target, 1 - Math.exp(-4 * dt));
    const shown = tmpColor.copy(this.col).lerp(P.dim, this.grey * 0.85);

    // Walls
    for (const w of this.walls) {
      const u = w.mat.uniforms;
      u.uColor.value.copy(shown);
      u.uTint.value.copy(P.kill);
      u.uTintAmt.value = this.dead * 0.55;
      u.uOpacity.value = (P.light ? 1.6 : 1) * (1 - this.grey * 0.3);
      u.uHi.value = this.hiVals[this.walls.indexOf(w)];
      u.uTime.value = this.time;
      w.edges.material.color.copy(shown);
      w.edges.material.opacity = 0.55 + this.hiVals[this.walls.indexOf(w)] * 0.45;
    }
    this.cracks.material.color.copy(P.light ? P.kill : P.ink);
    this.cracks.material.opacity = this.dead * 0.9;

    // Limit line: brighter as memory approaches it
    const near = clamp01((this.fill - 0.55) / 0.4);
    this.limitLine.material.color.copy(P.dim).lerp(this.col, near);
    this.limitLine.material.opacity = (0.55 + near * 0.45) * built;

    // Liquid
    const level = Math.min(Math.max(this.fill, 0), 1) * (H - 0.012);
    this.liquid.scale.y = Math.max(0.001, level);
    this.liquid.visible = level > 0.002;
    const turb = killed || exited ? 0.003 : this.fillT >= 0.9 ? 0.03 : this.fillT >= 0.7 ? 0.017 : 0.008;
    this.amp = damp(this.amp, turb, 2, dt);
    const lu = this.liqMat.uniforms;
    lu.uTime.value = this.time * (this.fillT >= 0.9 ? 1.7 : 1);
    lu.uAmp.value = Math.min(this.amp, level * 0.35); // waves never taller than the liquid itself
    lu.uScaleY.value = this.liquid.scale.y;
    lu.uColor.value.copy(shown);
    lu.uDeep.value.copy(shown).lerp(P.void, P.light ? 0.15 : 0.62);
    lu.uOpacity.value = P.light ? 0.75 : 0.85;

    // Peak line
    this.peakLine.position.y = Math.min(this.peak, 1) * (H - 0.012);
    this.peakLine.material.color.copy(P.ink);
    this.peakLine.material.opacity = this.peak > 0.02 ? 0.75 * built : 0;

    // Core
    const breathe = 1 + Math.sin(this.time * 2.4) * 0.06 * (1 - this.grey);
    const cs = Math.max(0.0001, this.core * breathe);
    this.coreGroup.scale.setScalar(cs);
    this.coreGroup.visible = this.core > 0.01;
    this.coreMesh.rotation.y += dt * 0.6;
    this.coreMesh.rotation.x += dt * 0.25;
    this.coreMesh.material.color.copy(shown).lerp(P.light ? P.ink : new THREE.Color(1, 1, 1), P.light ? 0.15 : 0.35);
    this.coreGlow.material.color.copy(shown);
    this.coreGlow.material.opacity = (P.light ? 0.35 : 0.9) * (1 - this.grey * 0.7);

    // CPU ring: speed and brightness follow CPU; stutters when throttled
    let speed = killed || exited ? 0 : 0.5 + Math.min(this.cpu, 1.2) * 5.5;
    if (this.throttleT > 0) {
      this.throttleT -= dt;
      if (Math.sin(this.time * 55) > -0.2) speed = 0; // freeze-frame strobe: the kernel pausing it
    }
    this.ringAngle += speed * dt;
    this.ring2Angle -= speed * 0.6 * dt;
    this.ring.rotation.z = this.ringAngle;
    this.ring2.rotation.z = this.ring2Angle;
    const ringShow = Math.max(0.0001, this.core);
    this.ringPivot.scale.setScalar(ringShow);
    this.ringPivot.visible = this.core > 0.01;
    this.ring.material.color.copy(this.throttleT > 0 ? P.warn : shown);
    this.ring.material.opacity = 0.45 + Math.min(this.cpu, 1) * 0.55;
    this.ring2.material.color.copy(shown);

    // PID slots
    this.pidAngle += dt * (killed || exited ? 0 : 0.28);
    this.pidRing.rotation.y = this.pidAngle;
    let pulse = 0;
    if (this.pulseT > 0) { this.pulseT -= dt; pulse = Math.sin((this.pulseT / 0.7) * Math.PI); }
    this.pidRing.scale.setScalar(Math.max(0.0001, built * (1 + pulse * 0.12)));
    this.pidRing.visible = built > 0.01;
    if (this.pidDirty || pulse > 0 || this._lastCol !== this.col.getHexString()) {
      const lit = Math.min(this.pidCount, this.pidLimit);
      const full = this.pidCount >= this.pidLimit;
      const on = tmpColor.copy(full ? P.warn : shown);
      if (pulse > 0) on.lerp(P.kill, pulse);
      const off = P.hair;
      for (let i = 0; i < this.pidLimit; i++) this.pids.setColorAt(i, i < lit ? on : off);
      this.pids.instanceColor.needsUpdate = true;
      this.pidDirty = false;
      this._lastCol = this.col.getHexString();
    }

    // Halo
    this.halo.material.color.copy(shown);
    this.halo.material.opacity = (P.light ? 0.18 : 0.32) * built * (0.7 + Math.min(this.fill, 1) * 0.5);

    // Kill moment
    if (this.killAnim) {
      const k = (this.killAnim.t += dt);
      const flash = k < 0.55 ? 1 - k / 0.55 : 0;
      this.ceilingFlash.material.color.copy(P.kill).lerp(new THREE.Color(1, 1, 1), Math.max(0, 1 - k * 6));
      this.ceilingFlash.material.opacity = flash * 0.9;
      const s = clamp01(k / 0.9);
      this.shock.scale.setScalar(0.3 + easeOutCubic(s) * 2.6);
      this.shock.material.color.copy(P.kill);
      this.shock.material.opacity = (1 - s) * 0.9;
      if (k > 2.4) { this.killAnim = null; this.ceilingFlash.material.opacity = 0; this.shock.material.opacity = 0; }
    }
    this.shake = damp(this.shake, 0, 7, dt);

    // Particles (shards on kill, sparks on dissolve)
    if (this.burst) {
      const b = this.burst;
      b.t += dt;
      const arr = b.points.geometry.attributes.position.array;
      for (let i = 0; i < arr.length; i += 3) {
        b.vel[i + 1] += b.gravity * dt;
        arr[i] += b.vel[i] * dt;
        arr[i + 1] += b.vel[i + 1] * dt;
        arr[i + 2] += b.vel[i + 2] * dt;
        if (arr[i + 1] < 0.01 && b.gravity < 0) { arr[i + 1] = 0.01; b.vel[i + 1] *= -0.3; b.vel[i] *= 0.6; b.vel[i + 2] *= 0.6; }
      }
      b.points.geometry.attributes.position.needsUpdate = true;
      b.points.material.opacity = 1 - clamp01((b.t - b.life * 0.4) / (b.life * 0.6));
      if (b.t > b.life) {
        this.group.remove(b.points);
        b.points.geometry.dispose();
        b.points.material.dispose();
        this.burst = null;
      }
    }
  }

  /** Meshes that can be hovered (detail view). */
  wallMeshes() { return this.walls.map((w) => w.plane); }

  dispose() {
    const keep = sharedGeometry();
    this.group.traverse((o) => {
      if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    for (const l of this.labels) l.dispose();
    if (this.limitLabel) this.limitLabel.dispose();
  }
}
