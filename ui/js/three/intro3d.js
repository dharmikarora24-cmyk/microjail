// intro3d.js: the opening scene.
//
// A slab of raw concrete under a floodlight. A steel rail, seven bars and a
// top crossbar fall from above the screen and slam into it, each impact
// throwing dust and concrete chips and shaking the camera. Then the wall
// lights clunk on and reveal MICROJAIL stencilled on the concrete wall
// behind the bars, and the dashboard's glass cell builds itself inside.
//
// Everything is generated in code (textures, particles), so it works
// offline. Colours follow the dashboard: steel blue-grey, cyan light,
// off-white paint.

import * as THREE from '../../vendor/three/three.module.js';
import { Cell, H as CELL_H } from './cell.js';
import { glowTexture } from './assets.js';
import { damp, easeInOut, clamp01 } from '../motion.js';

const C = {
  void: '#0a121b', slab: '#3b4757', wall: '#222d39', steel: '#8ea2b6', paint: '#e6eef5',
  light: '#e3f7ff', cyan: '#46e0ec', dust: '#7f8e9e', chip: '#66768a',
};
const G = 38;               // gravity for falling steel (world units / s^2), a bit theatrical
const BAR_H = 3.0;
const RAIL_H = 0.16;
const BAR_X = [-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4];
const BAR_ORDER = [3, 2, 4, 1, 5, 0, 6]; // centre outwards
const BARS_Z = 0.9;

/* ---------- Generated textures ---------- */
function rand(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

function concreteCanvas(base, { size = 512, seed = 7, seams = false } = {}) {
  const r = rand(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  // Large soft blotches (uneven cement)
  for (let i = 0; i < 140; i++) {
    const x = r() * size, y = r() * size, rad = 20 + r() * 90;
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    const light = r() > 0.5;
    grad.addColorStop(0, light ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Fine grain
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 26;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // Aggregate specks and air pits
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.22)';
    g.fillRect(r() * size, r() * size, 1 + r() * 1.6, 1 + r() * 1.6);
  }
  for (let i = 0; i < 160; i++) {
    const x = r() * size, y = r() * size, rad = 0.8 + r() * 2.4;
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.beginPath(); g.arc(x + 0.6, y + 0.8, rad * 0.8, 0, Math.PI); g.fill();
  }
  if (seams) {
    // Cast-in-place wall: formwork panel seams and tie holes, like a real cell block
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 2;
    for (let x = 0; x <= size; x += size / 2) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, size); g.stroke(); }
    for (let y = 0; y <= size; y += size / 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(size, y); g.stroke(); }
    for (let x = size / 8; x < size; x += size / 4) {
      for (let y = size / 8; y < size; y += size / 4) {
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.beginPath(); g.arc(x, y + 1.5, 4, 0, Math.PI); g.fill();
      }
    }
    // Water stains running down
    for (let i = 0; i < 18; i++) {
      const x = r() * size, w = 4 + r() * 14, len = 60 + r() * 200, y = r() * size * 0.5;
      const grad = g.createLinearGradient(0, y, 0, y + len);
      grad.addColorStop(0, 'rgba(0,0,0,0.12)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x, y, w, len);
    }
  } else {
    // Hairline cracks in the slab
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 1;
    for (let k = 0; k < 6; k++) {
      let x = r() * size, y = r() * size, a = r() * Math.PI * 2;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 14; s++) { a += (r() - 0.5) * 0.9; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); }
      g.stroke();
    }
  }
  return c;
}

function canvasTexture(canvas, repeatX = 1, repeatY = 1, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = rand(11);
  for (let i = 0; i < 14; i++) {
    const x = 40 + r() * 48, y = 40 + r() * 48, rad = 18 + r() * 26;
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, 'rgba(255,255,255,0.30)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.85)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** MICROJAIL in stencil letters, with worn paint and a few drips. */
function stencilCanvas(fontFamily) {
  const W = 2048, Hh = 560;
  const c = document.createElement('canvas');
  c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  const text = 'MICROJAIL';
  const size = 360;
  g.font = `900 ${size}px "${fontFamily}", "Plex Condensed", Impact, sans-serif`;
  g.textBaseline = 'alphabetic';
  const tracking = size * 0.11; // letters spaced like a painted sign
  const widths = [...text].map((ch) => g.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * (text.length - 1);
  let x = (W - total) / 2;
  const base = 400;
  g.fillStyle = '#ffffff';
  [...text].forEach((ch, i) => { g.fillText(ch, x, base); x += widths[i] + tracking; });
  // Drips under some letters
  const r = rand(5);
  for (let i = 0; i < 9; i++) {
    const dx = (W - total) / 2 + r() * total, len = 30 + r() * 90, w = 3 + r() * 5;
    const grad = g.createLinearGradient(0, base - 10, 0, base + len);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(dx, base - 10, w, len);
  }
  // Worn paint: knock out specks and scuffs
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.75})`;
    g.fillRect(r() * W, r() * Hh, 1 + r() * 3, 1 + r() * 3);
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.3})`;
    g.beginPath();
    g.ellipse(r() * W, 120 + r() * 300, 4 + r() * 14, 1 + r() * 3, r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  return c;
}

/* ---------- Dust particles (soft, per-particle size and fade) ---------- */
const DUST_VS = /* glsl */ `
  attribute float aSize; attribute float aAlpha;
  uniform float uPx;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPx / max(0.1, -mv.z);
    vA = aAlpha;
  }`;
const DUST_FS = /* glsl */ `
  uniform sampler2D uMap; uniform vec3 uColor;
  varying float vA;
  void main() {
    vec4 t = texture2D(uMap, gl_PointCoord);
    gl_FragColor = vec4(uColor, t.a * vA);
    #include <colorspace_fragment>
  }`;

export function createIntroScene(stage, el, { audio: initialAudio = null, fontFamily, onImpact, calm = false } = {}) {
  let audio = initialAudio; // set after the visitor's click (browsers only allow sound then)
  const tier = stage.tier;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(C.void, 9, 24);
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 80);
  const disposables = [];
  const track = (o) => { disposables.push(o); return o; };

  /* Lights */
  const hemi = new THREE.HemisphereLight('#9fb3c8', '#05080c', 0.05);
  scene.add(hemi);
  const flood = new THREE.SpotLight(C.light, 0, 0, 0.62, 0.65, 0);
  flood.position.set(0.4, 8, 4.2);
  flood.target.position.set(0, 0.6, 0);
  scene.add(flood, flood.target);
  const wallLight = new THREE.SpotLight('#cdefff', 0, 0, 0.75, 0.8, 0);
  wallLight.position.set(0, 6.2, 1.2);
  wallLight.target.position.set(0, 2.2, -2.2);
  scene.add(wallLight, wallLight.target);
  const rim = new THREE.PointLight(C.cyan, 0, 0, 0);
  rim.position.set(0, 2.2, -1.2);
  scene.add(rim);

  /* Slab: the cemented ground */
  const slabTex = track(canvasTexture(concreteCanvas(C.slab, { seed: 7 }), 2.5, 1.25));
  const slabMat = track(new THREE.MeshStandardMaterial({ map: slabTex, bumpMap: slabTex, bumpScale: 0.035, roughness: 0.95, metalness: 0 }));
  const slab = new THREE.Mesh(track(new THREE.BoxGeometry(11, 0.7, 5.5)), slabMat);
  slab.position.set(0, -0.35, -0.2);
  scene.add(slab);

  /* Wall with the stencil */
  const wallTex = track(canvasTexture(concreteCanvas(C.wall, { seed: 3, seams: true }), 3, 1.5));
  const wall = new THREE.Mesh(track(new THREE.PlaneGeometry(16, 8)), track(new THREE.MeshStandardMaterial({ map: wallTex, bumpMap: wallTex, bumpScale: 0.02, roughness: 1 })));
  wall.position.set(0, 3.6, -2.95);
  scene.add(wall);

  const textTex = track(new THREE.CanvasTexture(stencilCanvas(fontFamily)));
  textTex.colorSpace = THREE.SRGBColorSpace;
  const textMat = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uMap: { value: textTex }, uPaint: { value: new THREE.Color(C.paint) }, uGlow: { value: new THREE.Color(C.cyan) }, uLit: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D uMap; uniform vec3 uPaint; uniform vec3 uGlow; uniform float uLit;
      varying vec2 vUv;
      void main() {
        float a = texture2D(uMap, vUv).a;
        vec3 col = uPaint * (0.05 + 0.95 * uLit) + uGlow * 0.12 * uLit;
        gl_FragColor = vec4(col, a * (0.03 + 0.97 * uLit)); // practically invisible until the wall lights come on
        #include <colorspace_fragment>
      }`,
  }));
  const text = new THREE.Mesh(track(new THREE.PlaneGeometry(8.6, 8.6 * 560 / 2048)), textMat);
  text.position.set(0, 2.45, -2.9);
  scene.add(text);

  // Two wall lamps that switch on with the wall light
  const lampMat = track(new THREE.MeshStandardMaterial({ color: '#1c2631', roughness: 0.6, metalness: 0.4, emissive: new THREE.Color(C.light), emissiveIntensity: 0 }));
  const lampGlows = [];
  for (const x of [-3.3, 3.3]) {
    const lamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.7, 0.16, 0.3)), lampMat);
    lamp.position.set(x, 4.25, -2.75);
    const glowS = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: glowTexture(), color: C.light, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })));
    glowS.scale.set(2.4, 1.2, 1);
    glowS.position.set(x, 4.1, -2.6);
    scene.add(lamp, glowS);
    lampGlows.push(glowS);
  }

  /* Steel */
  const steelMat = track(new THREE.MeshStandardMaterial({ color: C.steel, metalness: 0.55, roughness: 0.32 }));
  const shadowTex = track(shadowTexture());
  const shadowGeo = track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  function piece(mesh, restY, startDelay, dropHeight, power, kind, x) {
    const shadow = new THREE.Mesh(shadowGeo, track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false })));
    shadow.position.set(x, 0.004, BARS_Z);
    scene.add(mesh, shadow);
    mesh.position.y = restY + dropHeight;
    mesh.frustumCulled = false; // drawn above the view while waiting, so its shader is ready before the click
    return { mesh, shadow, restY, start: startDelay, h: dropHeight, power, kind, x, landed: false, bounceT: 0, whooshed: false };
  }
  const pieces = [];
  const rail = new THREE.Mesh(track(new THREE.BoxGeometry(5.5, RAIL_H, 0.26)), steelMat);
  rail.position.set(0, 0, BARS_Z);
  pieces.push(piece(rail, RAIL_H / 2, 0.55, 6.5, 0.9, 'rail', 0));
  const barGeo = track(new THREE.CylinderGeometry(0.075, 0.075, BAR_H, tier.name === 'low' ? 10 : 18));
  BAR_ORDER.forEach((idx, k) => {
    const bar = new THREE.Mesh(barGeo, steelMat);
    bar.position.set(BAR_X[idx], 0, BARS_Z);
    pieces.push(piece(bar, RAIL_H + BAR_H / 2, 1.0 + k * 0.15, 7, 0.75, 'bar', BAR_X[idx]));
  });
  const cross = new THREE.Mesh(track(new THREE.BoxGeometry(5.5, 0.2, 0.28)), steelMat);
  cross.position.set(0, 0, BARS_Z);
  pieces.push(piece(cross, RAIL_H + BAR_H + 0.1, 2.35, 5.5, 1.4, 'cross', 0));

  /* The dashboard's glass cell, built inside the bars at the end */
  const cell = new Cell({ tier, pids: 64 });
  cell.group.scale.setScalar(0.0001); // grows to full size when it materializes
  cell.group.position.set(0, 0.002, -1.0);
  cell.setRaw({ fill: 0.42, peak: 0.5, cpu: 0.6, pids: 12 });
  scene.add(cell.group);

  /* Dust */
  const DUST = { high: 1000, medium: 600, low: 300 }[tier.name] || 400;
  const dPos = new Float32Array(DUST * 3), dSize = new Float32Array(DUST), dAlpha = new Float32Array(DUST);
  const dVel = new Float32Array(DUST * 3), dLife = new Float32Array(DUST), dAge = new Float32Array(DUST).fill(99), dGrow = new Float32Array(DUST);
  const dustGeo = track(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
  dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dAlpha, 1));
  const dustMat = track(new THREE.ShaderMaterial({
    vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthWrite: false,
    uniforms: { uMap: { value: track(puffTexture()) }, uColor: { value: new THREE.Color(C.dust) }, uPx: { value: 400 } },
  }));
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);
  let dustCursor = 0;
  function emitDust(x, z, count, spreadX, strength) {
    for (let n = 0; n < count; n++) {
      const i = dustCursor; dustCursor = (dustCursor + 1) % DUST;
      const a = Math.random() * Math.PI * 2;
      const sp = (0.5 + Math.random() * 1.8) * strength;
      dPos[i * 3] = x + (Math.random() - 0.5) * spreadX;
      dPos[i * 3 + 1] = 0.05 + Math.random() * 0.1;
      dPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
      dVel[i * 3] = Math.cos(a) * sp * 1.3;
      dVel[i * 3 + 1] = 0.25 + Math.random() * 0.9 * strength;
      dVel[i * 3 + 2] = Math.sin(a) * sp * 0.7;
      dLife[i] = 1.0 + Math.random() * 1.0;
      dAge[i] = 0;
      dGrow[i] = 0.25 + Math.random() * 0.45;
    }
  }

  /* Concrete chips */
  const CHIPS = tier.name === 'low' ? 70 : 150;
  const chips = new THREE.InstancedMesh(track(new THREE.BoxGeometry(0.032, 0.022, 0.028)), track(new THREE.MeshStandardMaterial({ color: C.chip, roughness: 1 })), CHIPS);
  chips.frustumCulled = false;
  const chipState = Array.from({ length: CHIPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), rv: new THREE.Vector3(), age: 99, life: 1.6 }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  let chipCursor = 0;
  function emitChips(x, z, count, spreadX) {
    for (let n = 0; n < count; n++) {
      const c = chipState[chipCursor]; chipCursor = (chipCursor + 1) % CHIPS;
      c.p.set(x + (Math.random() - 0.5) * spreadX, 0.04, z + (Math.random() - 0.5) * 0.2);
      const a = Math.random() * Math.PI * 2, sp = 0.8 + Math.random() * 2.4;
      c.v.set(Math.cos(a) * sp, 1.6 + Math.random() * 2.4, Math.sin(a) * sp * 0.6);
      c.rv.set(Math.random() * 14, Math.random() * 14, Math.random() * 14);
      c.age = 0; c.life = 0.8 + Math.random() * 0.5;
    }
  }
  scene.add(chips);

  /* Impact rings on the slab */
  const ringGeo = track(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2));
  const rings = [];
  function ring(x, z, power) {
    const m = new THREE.Mesh(ringGeo, track(new THREE.MeshBasicMaterial({ color: C.dust, transparent: true, opacity: 0.5, depthWrite: false })));
    m.position.set(x, 0.01, z);
    scene.add(m);
    rings.push({ m, age: 0, power });
  }

  /* Timeline */
  let t = -1;            // seconds since the visitor clicked (-1 = waiting at the gate)
  let startAt = 0;       // performance.now() at the click: the timeline follows the real clock,
                         // so a slow computer drops frames but never falls behind the soundtrack
  let shake = 0;
  let floodOn = 0, floodTarget = 0;
  let wallLit = 0, wallTarget = 0;
  let outro = 0;          // 0..1 camera pull-back at the end
  const events = [];
  const at = (time, fn) => events.push({ time, fn, done: false });

  at(0.0, () => { audio && audio.floodlight(); });
  at(3.05, () => { audio && audio.lightsOn(); wallTarget = 1; });
  at(3.2, () => { cell.group.scale.setScalar(1.1); cell.materialize(); });

  function flickerFlood(time) {
    // Floodlight warming up: on, off, on, off, then steady
    if (time < 0) return 0.0;
    const steps = [[0.0, 1], [0.07, 0.15], [0.16, 0.9], [0.24, 0.1], [0.36, 1]];
    let v = 0;
    for (const [s, val] of steps) if (time >= s) v = val;
    return v;
  }

  function impact(p) {
    p.landed = true;
    p.bounceT = 0;
    const strength = p.kind === 'cross' ? 1.4 : p.kind === 'rail' ? 1.1 : 0.85;
    if (!calm) shake = Math.min(1.6, shake + (p.kind === 'cross' ? 1.3 : p.kind === 'rail' ? 0.8 : 0.5)); // calm mode: no shaking
    const span = p.kind === 'bar' ? 0.3 : 5.0;
    emitDust(p.x, BARS_Z, Math.round(DUST * (p.kind === 'bar' ? 0.05 : 0.14) * (calm ? 0.5 : 1)), span, strength);
    emitChips(p.x, BARS_Z, p.kind === 'bar' ? 5 : 16, span);
    ring(p.x, BARS_Z, strength);
    if (audio) { if (p.kind === 'cross') audio.slam(); else audio.clang(p.power); audio.dust(); }
    if (onImpact) onImpact(p.kind);
  }

  function updatePieces(dt) {
    for (const p of pieces) {
      const lt = t - p.start;
      if (lt < 0) { p.mesh.position.y = p.restY + p.h + 2; continue; } // waiting above the screen
      const fallTime = Math.sqrt((2 * p.h) / G);
      if (!p.whooshed) { p.whooshed = true; if (audio) audio.whoosh(fallTime); }
      if (!p.landed) {
        const y = p.restY + p.h - 0.5 * G * lt * lt;
        if (lt >= fallTime) { p.mesh.position.y = p.restY; impact(p); }
        else p.mesh.position.y = y;
      } else {
        // Small damped bounce and wobble after landing
        p.bounceT += dt;
        const k = Math.exp(-p.bounceT * 9);
        p.mesh.position.y = p.restY + Math.abs(Math.sin(p.bounceT * 26)) * 0.05 * k;
        p.mesh.rotation.z = Math.sin(p.bounceT * 30) * 0.012 * k * (p.kind === 'bar' ? 1 : 0.3);
      }
      const height = Math.max(0, p.mesh.position.y - p.restY);
      const s = p.kind === 'bar' ? 0.5 : 6.2;
      p.shadow.scale.set(s * (1 + height * 0.08), 1, p.kind === 'bar' ? 0.5 : 0.9);
      p.shadow.material.opacity = clamp01(1 - height / p.h) * 0.75 * (0.25 + floodOn * 0.75);
    }
  }

  function updateParticles(dt) {
    for (let i = 0; i < DUST; i++) {
      if (dAge[i] >= dLife[i]) { dAlpha[i] = 0; continue; }
      dAge[i] += dt;
      const k = dAge[i] / dLife[i];
      const drag = Math.exp(-2.4 * dt);
      dVel[i * 3] *= drag; dVel[i * 3 + 2] *= drag;
      dVel[i * 3 + 1] = dVel[i * 3 + 1] * Math.exp(-1.6 * dt) + 0.05 * dt;
      dPos[i * 3] += dVel[i * 3] * dt;
      dPos[i * 3 + 1] += dVel[i * 3 + 1] * dt;
      dPos[i * 3 + 2] += dVel[i * 3 + 2] * dt;
      dSize[i] = 0.25 + dGrow[i] * 1.6 * Math.sqrt(k);
      dAlpha[i] = (k < 0.1 ? k / 0.1 : Math.pow(1 - (k - 0.1) / 0.9, 1.6)) * 0.32 * (0.4 + floodOn * 0.6);
    }
    dustGeo.attributes.position.needsUpdate = true;
    dustGeo.attributes.aSize.needsUpdate = true;
    dustGeo.attributes.aAlpha.needsUpdate = true;

    for (let i = 0; i < CHIPS; i++) {
      const c = chipState[i];
      if (c.age >= c.life) { m4.makeScale(0, 0, 0); chips.setMatrixAt(i, m4); continue; }
      c.age += dt;
      c.v.y -= 9.8 * dt;
      c.p.addScaledVector(c.v, dt);
      if (c.p.y < 0.02) { c.p.y = 0.02; c.v.y *= -0.35; c.v.x *= 0.6; c.v.z *= 0.6; c.rv.multiplyScalar(0.6); }
      c.r.x += c.rv.x * dt; c.r.y += c.rv.y * dt; c.r.z += c.rv.z * dt;
      q.setFromEuler(c.r);
      const s = 1 - clamp01((c.age - c.life * 0.7) / (c.life * 0.3));
      sc.set(s, s, s);
      m4.compose(c.p, q, sc);
      chips.setMatrixAt(i, m4);
    }
    chips.instanceMatrix.needsUpdate = true;

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt;
      const k = r.age / 0.5;
      r.m.scale.setScalar(0.2 + k * 1.6 * r.power);
      r.m.material.opacity = Math.max(0, 0.22 * (1 - k));
      if (k >= 1) { scene.remove(r.m); r.m.material.dispose(); rings.splice(i, 1); }
    }
  }

  let baseDist = 9;
  function frame(w, h) {
    const aspect = w / h;
    camera.aspect = aspect;
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // Fit about 7.6 units of width and 4.4 of height: works from portrait phones to ultrawide
    // Portrait phones: frame just the bars (5.5 units wide) so the scene isn't tiny.
    const halfW = aspect < 1 ? 4.0 : 3.8;
    baseDist = Math.max(halfW / (tanV * aspect), 2.25 / tanV);
    // Fog starts behind the wall whatever the camera distance (tall screens put the camera far back).
    scene.fog.near = baseDist + 3;
    scene.fog.far = baseDist + 18;
    camera.updateProjectionMatrix();
    dustMat.uniforms.uPx.value = (h * stage.renderer.getPixelRatio()) / (2 * tanV);
  }

  let time = 0;
  const view = {
    el, scene, camera,
    update(dt) {
      time += dt;
      if (startAt) t = (performance.now() - startAt) / 1000;
      for (const e of events) if (!e.done && t >= e.time) { e.done = true; e.fn(); }

      floodTarget = t < 0 ? 0 : flickerFlood(t);
      floodOn = t < 0.4 ? floodTarget : damp(floodOn, floodTarget, 10, dt);
      flood.intensity = 3.4 * floodOn;
      hemi.intensity = 0.05 + 0.22 * floodOn + 0.15 * wallLit;
      wallLit = damp(wallLit, wallTarget, 6, dt);
      const flick = wallTarget ? (!calm && t < 3.25 ? (Math.sin(t * 90) > 0 ? 1 : 0.3) : 1) : 0;
      wallLight.intensity = 2.6 * wallLit * flick;
      textMat.uniforms.uLit.value = wallLit * flick;
      lampMat.emissiveIntensity = 1.8 * wallLit * flick;
      for (const g of lampGlows) g.material.opacity = 0.75 * wallLit * flick;
      rim.intensity = 1.2 * floodOn + 1.4 * wallLit;

      updatePieces(dt);
      updateParticles(dt);
      cell.update(dt, time);

      // Camera: slow push-in at the gate, impact shake, and the final pull-back
      shake = damp(shake, 0, 7, dt);
      const pull = easeInOut(clamp01(outro));
      const dist = baseDist * (1.06 - Math.min(Math.max(t, 0), 3) * 0.02) + pull * 4.5;
      camera.position.set(
        Math.sin(time * 0.15) * 0.15 + (Math.random() - 0.5) * shake * 0.09,
        1.75 + pull * 2.4 + (Math.random() - 0.5) * shake * 0.09,
        BARS_Z + dist,
      );
      camera.lookAt(0, 1.55 + pull * 0.4, 0);
    },
    beforeRender: frame,
    dispose() {
      cell.dispose();
      for (const o of disposables) if (o && o.dispose) o.dispose();
      for (const r of rings) r.m.material.dispose();
    },
  };
  const remove = stage.add(view);

  return {
    view,
    start() { if (!startAt) { startAt = performance.now(); t = 0; } },
    /** Compile every shader now (during the "click to open" screen) to avoid a stall after the click. */
    async warmUp() {
      frame(el.clientWidth || 1280, el.clientHeight || 720);
      const r = stage.renderer;
      try {
        const parallel = r.extensions && r.extensions.has && r.extensions.has('KHR_parallel_shader_compile');
        if (parallel && r.compileAsync) await r.compileAsync(scene, camera); else r.compile(scene, camera);
      } catch { /* best effort */ }
    },
    setAudio(a) { audio = a; },
    get time() { return t; },
    setOutro(v) { outro = v; },
    remove,
  };
}

export const INTRO_LENGTH = 4.4; // seconds from click until the pull-back starts
