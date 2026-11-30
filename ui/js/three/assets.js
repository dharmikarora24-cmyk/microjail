// assets.js: small generated textures and text labels for the 3D scenes.
// Labels are drawn with canvas fillText, which treats any string as plain
// text, so data shown in 3D is as safe as data shown with textContent.

import * as THREE from '../../vendor/three/three.module.js';

let glow = null;
export function glowTexture() {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glow = new THREE.CanvasTexture(c);
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}

const FONT_MAIN = '600 44px "Plex Sans", system-ui, sans-serif';
const FONT_SUB = '500 34px "Plex Sans", system-ui, sans-serif';

/**
 * A camera-facing text label. height = world units of the main line.
 * Returns { sprite, set(main, sub), setColor(hex), dispose() }.
 */
export function makeLabel(main, sub = '', { height = 0.09, color = '#e6eef5', subColor = '#93a7bc', align = 'left' } = {}) {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  const makeTexture = () => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    return t;
  };
  let texture = makeTexture();
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 10;
  let state = { main, sub, color, subColor };

  function draw() {
    const { main: m, sub: s } = state;
    g.font = FONT_MAIN;
    const w1 = g.measureText(m).width;
    g.font = FONT_SUB;
    const w2 = s ? g.measureText(s).width : 0;
    const w = Math.ceil(Math.max(w1, w2) + 24);
    const h = s ? 100 : 60;
    const newW = Math.max(8, w);
    if ((canvas.width !== newW || canvas.height !== h) && texture.version > 0) {
      // WebGL2 textures can't change size after upload: swap in a new one for the new text width.
      texture.dispose();
      texture = makeTexture();
      material.map = texture;
    }
    canvas.width = newW;
    canvas.height = h;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.textBaseline = 'top';
    g.textAlign = align === 'center' ? 'center' : 'left';
    const x = align === 'center' ? canvas.width / 2 : 12;
    // A soft dark halo behind the letters keeps labels readable over busy 3D.
    g.shadowColor = 'rgba(0, 0, 0, 0.55)';
    g.shadowBlur = 8;
    g.font = FONT_MAIN;
    g.fillStyle = state.color;
    g.fillText(m, x, 6);
    if (s) {
      g.font = FONT_SUB;
      g.fillStyle = state.subColor;
      g.fillText(s, x, 58);
    }
    g.shadowBlur = 0;
    texture.needsUpdate = true;
    const unit = height / 44; // world units per canvas pixel of the main font
    sprite.scale.set(canvas.width * unit, canvas.height * unit, 1);
  }
  draw();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);

  return {
    sprite,
    set(m, s = state.sub) { if (m !== state.main || s !== state.sub) { state = { ...state, main: m, sub: s }; draw(); } },
    setColor(c, sc = state.subColor) { if (c !== state.color || sc !== state.subColor) { state = { ...state, color: c, subColor: sc }; draw(); } },
    dispose() { texture.dispose(); material.dispose(); },
  };
}

/** Square loop of points at height y (for limit and peak lines). */
export function squareLoop(half, y) {
  const g = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-half, y, -half), new THREE.Vector3(half, y, -half),
    new THREE.Vector3(half, y, half), new THREE.Vector3(-half, y, half),
  ]);
  return g;
}

/** Floor grid that fades out with distance. */
export function floorGrid(size = 40, spacing = 0.5, fadeNear = 2, fadeFar = 9) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color('#253a51') }, uSpacing: { value: spacing }, uNear: { value: fadeNear }, uFar: { value: fadeFar }, uAlpha: { value: 0.55 } },
    vertexShader: `
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uSpacing; uniform float uNear; uniform float uFar; uniform float uAlpha;
      varying vec3 vW;
      void main() {
        vec2 c = vW.xz / uSpacing;
        vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        float fade = 1.0 - smoothstep(uNear, uFar, length(vW.xz));
        gl_FragColor = vec4(uColor, line * fade * uAlpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = -1;
  return mesh;
}
