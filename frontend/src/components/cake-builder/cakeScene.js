// three.js model of the cake: sponge layers, cream, drips, decorations,
// candles, the message on top and the plate. Kept apart from the React
// component (Cake3DViewer.js), which only owns the renderer, the animation
// loop and input.
//
// Performance: every repeated small piece (berry, seed, sprinkle, drip,
// candle...) is drawn with one InstancedMesh per kind, so a decorated cake is
// a few dozen draw calls instead of several hundred meshes with their own
// materials. Random placement uses a seeded generator, so changing the cream
// does not reshuffle the berries.
import * as THREE from 'three';
import { presetKey } from './menuPresets';

/* ── Colours (keyed by the standard menu items, in any language) ─────────── */
const FILLING_COLORS = {
  chocolate:  { base: 0x2e1006, mid: 0x5c2210, light: 0x9b5a30 },
  vanilla:    { base: 0xf0d878, mid: 0xf5e498, light: 0xfdf5cc },
  strawberry: { base: 0xc0182c, mid: 0xe03050, light: 0xff7090 },
  red_velvet: { base: 0x7a0000, mid: 0x9a0808, light: 0xc01818 },
  default:    { base: 0xb07840, mid: 0xd09a60, light: 0xe8c080 },
};
const CREAM_COLORS = {
  buttercream:     { top: 0xfbecd0, side: 0xf6e2bb, drip: 0xf0c770 },
  chocolate_cream: { top: 0x2a0e04, side: 0x3d1608, drip: 0x1a0803 },
  vanilla_cream:   { top: 0xfbf4dc, side: 0xf6ecc4, drip: 0xf2dc7c },
  default:         { top: 0xfbecd0, side: 0xf6e2bb, drip: 0xf0c770 },
};

const clamp255 = (v) => Math.max(0, Math.min(255, v));
function shade(color, amount) {
  const r = clamp255(((color >> 16) & 0xff) + amount);
  const g = clamp255(((color >> 8) & 0xff) + amount);
  const b = clamp255((color & 0xff) + amount);
  return (r << 16) | (g << 8) | b;
}
const hexToInt = (hex) => (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : null);
const luminance = (c) => 0.299 * ((c >> 16) & 0xff) + 0.587 * ((c >> 8) & 0xff) + 0.114 * (c & 0xff);

// A colour picked by the shop owner wins over the standard palette.
export function fillingPalette(filling) {
  const custom = hexToInt(filling?.color);
  if (custom !== null) return { base: shade(custom, -30), mid: custom, light: shade(custom, 50) };
  return FILLING_COLORS[presetKey('fillings', filling)] || FILLING_COLORS.default;
}
export function creamPalette(cream) {
  const custom = hexToInt(cream?.color);
  if (custom !== null) return { top: shade(custom, 20), side: custom, drip: shade(custom, -20) };
  return CREAM_COLORS[presetKey('creams', cream)] || CREAM_COLORS.default;
}

/* ── Seeded randomness ─────────────────────────────────────────────────── */
function hashString(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function seededRandom(seed) {
  let a = hashString(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── Size of the model ─────────────────────────────────────────────────── */
// Shops may sell cakes up to 100 kg; the preview caps the model at 4 kg so a
// big cake still fits on screen and stays cheap to draw.
export function cakeDims(weightKg, isSquare) {
  const kg = Math.min(Math.max(Number(weightKg) || 1, 0.5), 4);
  return {
    radius: isSquare ? 0.30 + kg * 0.055 : 0.33 + kg * 0.11,
    layerH: 0.16 + kg * 0.024,
    layers: Math.min(Math.max(Math.round(1 + kg * 0.8), 1), 4),
    gapH: 0.036,
  };
}

const isSquareShape = (shape) => {
  const slug = (shape?.slug || '').toLowerCase();
  return slug === 'square' || (!slug && /квадр|square|inedördül/i.test(shape?.name || ''));
};

/* ── Instanced pieces ──────────────────────────────────────────────────── */
const std = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, ...opts });
// Cream: soft velvety sheen at grazing angles, like whipped butter cream.
const creamMat = (color, opts = {}) => new THREE.MeshPhysicalMaterial({
  color, sheen: 0.3, sheenRoughness: 0.5, sheenColor: 0xffffff, ...opts,
});
const dummy = new THREE.Object3D();

// Collects many copies of the same piece and turns each kind into one
// InstancedMesh. `scale` is a number or [x, y, z]; `color` is optional but
// must then be given for every copy of that kind.
class Instancer {
  constructor() { this.kinds = new Map(); }

  add(key, make, pos, rot = [0, 0, 0], scale = 1, color) {
    let kind = this.kinds.get(key);
    if (!kind) { kind = { make, items: [] }; this.kinds.set(key, kind); }
    kind.items.push({ pos, rot, scale, color });
  }

  // Drops copies for which keep(item) is false (e.g. inside a cut slice).
  filter(keep) {
    for (const kind of this.kinds.values()) kind.items = kind.items.filter(keep);
  }

  build(group) {
    const color = new THREE.Color();
    for (const { make, items } of this.kinds.values()) {
      if (!items.length) continue;
      const { geometry, material } = make();
      const mesh = new THREE.InstancedMesh(geometry, material, items.length);
      items.forEach((it, i) => {
        dummy.position.set(...it.pos);
        dummy.rotation.set(...it.rot);
        if (Array.isArray(it.scale)) dummy.scale.set(...it.scale); else dummy.scale.setScalar(it.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (it.color !== undefined) mesh.setColorAt(i, color.setHex(it.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = true;
      group.add(mesh);
    }
  }
}

// Shapes of the pieces, created once per model build.
const PIECES = {
  strawberry: () => {
    const pts = [[0, 0], [0.028, 0.014], [0.048, 0.038], [0.052, 0.062], [0.046, 0.088], [0.032, 0.108], [0.014, 0.120], [0, 0.124]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    return { geometry: new THREE.LatheGeometry(pts, 20), material: new THREE.MeshPhysicalMaterial({ color: 0xd01428, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.25 }) };
  },
  seed: () => ({ geometry: new THREE.SphereGeometry(0.005, 4, 4), material: std(0xffee88, { roughness: 0.8 }) }),
  leaf: () => ({ geometry: new THREE.PlaneGeometry(0.020, 0.034), material: std(0x228833, { roughness: 0.8, side: THREE.DoubleSide }) }),
  orangeRind: () => ({ geometry: new THREE.CylinderGeometry(0.065, 0.065, 0.020, 32), material: std(0xff7700, { roughness: 0.5 }) }),
  orangeFlesh: () => ({ geometry: new THREE.CylinderGeometry(0.054, 0.054, 0.022, 32), material: std(0xffaa22, { roughness: 0.4 }) }),
  orangeSegment: () => ({ geometry: new THREE.BoxGeometry(0.003, 0.024, 0.05), material: std(0xffcc44, { roughness: 0.6 }) }),
  blueberry: () => {
    const g = new THREE.SphereGeometry(0.027, 12, 12);
    g.scale(1, 0.84, 1);
    return { geometry: g, material: new THREE.MeshPhysicalMaterial({ color: 0x2e1a5e, roughness: 0.35, sheen: 1, sheenColor: 0x8fa0d8, sheenRoughness: 0.4 }) };
  },
  blueberryCrown: () => ({ geometry: new THREE.CylinderGeometry(0.007, 0.012, 0.006, 6), material: std(0x1a0a3a, { roughness: 0.8 }) }),
  sprinkle: () => ({ geometry: new THREE.CylinderGeometry(0.007, 0.007, 0.030, 6), material: std(0xffffff, { roughness: 0.5, metalness: 0.2 }) }),
  shard: () => ({ geometry: new THREE.PlaneGeometry(1, 1), material: std(0xffffff, { roughness: 0.18, metalness: 0.18, side: THREE.DoubleSide }) }),
  chocolateBall: () => ({ geometry: new THREE.SphereGeometry(0.020, 8, 8), material: std(0x2a0e04, { roughness: 0.28, metalness: 0.22 }) }),
  petal: () => {
    const g = new THREE.SphereGeometry(0.022, 8, 8);
    g.scale(1, 0.44, 1.5);
    return { geometry: g, material: std(0xffffff, { roughness: 0.6 }) };
  },
  flowerCentre: () => ({ geometry: new THREE.SphereGeometry(0.019, 8, 8), material: std(0xffee44, { roughness: 0.5 }) }),
  candle: () => ({ geometry: new THREE.CylinderGeometry(0.018, 0.018, 1, 12), material: std(0xffffff, { roughness: 0.55 }) }),
  wick: () => ({ geometry: new THREE.CylinderGeometry(0.003, 0.003, 0.020, 4), material: std(0x1a1008, { roughness: 0.9 }) }),
};

const TAU = Math.PI * 2;

// A point on the top, uniform over the ring between minR and maxR.
function spot(rand, minR, maxR) {
  const a = rand() * TAU;
  const r = Math.sqrt(minR * minR + rand() * (maxR * maxR - minR * minR));
  return [Math.cos(a) * r, Math.sin(a) * r];
}

function addStrawberry(inst, rand, x, y, z) {
  inst.add('strawberry', PIECES.strawberry, [x, y, z], [0, rand() * TAU, 0]);
  for (let s = 0; s < 14; s++) {
    const phi = 0.2 + rand();
    const theta = rand() * TAU;
    const r = 0.048 * Math.sin(phi);
    inst.add('seed', PIECES.seed, [x + r * Math.cos(theta), y + 0.052 * (1 - Math.cos(phi)), z + r * Math.sin(theta)]);
  }
  for (let l = 0; l < 5; l++) {
    const a = (l / 5) * TAU;
    inst.add('leaf', PIECES.leaf, [x + Math.cos(a) * 0.016, y + 0.128, z + Math.sin(a) * 0.016], [Math.PI / 5, a, 0]);
  }
}

function addOrangeSlice(inst, x, y, z) {
  inst.add('orangeRind', PIECES.orangeRind, [x, y + 0.010, z]);
  inst.add('orangeFlesh', PIECES.orangeFlesh, [x, y + 0.011, z]);
  for (let s = 0; s < 8; s++) inst.add('orangeSegment', PIECES.orangeSegment, [x, y + 0.012, z], [0, (s / 8) * TAU, 0]);
}

function addBlueberry(inst, x, y, z) {
  const R = 0.027 * 0.84;
  inst.add('blueberry', PIECES.blueberry, [x, y + R, z]);
  inst.add('blueberryCrown', PIECES.blueberryCrown, [x, y + 2 * R - 0.003, z]);
}

const SPRINKLE_COLORS = [0xff3366, 0x33aaff, 0xffcc00, 0x66dd44, 0xff8800, 0xcc44ff, 0xff66aa, 0x00ccee];
function addSprinkles(inst, rand, y, minR, maxR, count) {
  for (let i = 0; i < count; i++) {
    const [x, z] = spot(rand, minR, maxR);
    inst.add('sprinkle', PIECES.sprinkle, [x, y + 0.010, z],
      [Math.PI / 2 + (rand() - 0.5) * 0.4, rand() * TAU, 0], 1,
      SPRINKLE_COLORS[Math.floor(rand() * SPRINKLE_COLORS.length)]);
  }
}

function addChocolate(inst, rand, y, minR, maxR) {
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + rand() * 0.4;
    const r = minR + rand() * (maxR - minR) * 0.8;
    const w = 0.055 + rand() * 0.055;
    const h = 0.080 + rand() * 0.090;
    inst.add('shard', PIECES.shard, [Math.cos(a) * r, y + h / 2 + 0.006, Math.sin(a) * r],
      [(rand() - 0.5) * 0.3, a + Math.PI / 2, (rand() - 0.5) * 0.25], [w, h, 1],
      i % 3 === 0 ? 0xfff4e0 : 0x2d0f04);
  }
  for (let i = 0; i < 10; i++) {
    const [x, z] = spot(rand, minR, maxR);
    inst.add('chocolateBall', PIECES.chocolateBall, [x, y + 0.020, z]);
  }
}

const PETAL_COLORS = [0xff6b9d, 0xffd166, 0x06d6a0, 0x118ab2];
function addFlowers(inst, ringR, y) {
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    const x = Math.cos(a) * ringR, z = Math.sin(a) * ringR;
    for (let p = 0; p < 5; p++) {
      const pa = (p / 5) * TAU;
      inst.add('petal', PIECES.petal, [x + Math.cos(pa) * 0.036, y + 0.010, z + Math.sin(pa) * 0.036], [0, pa, 0], 1, PETAL_COLORS[i]);
    }
    inst.add('flowerCentre', PIECES.flowerCentre, [x, y + 0.017, z]);
  }
}

/* ── Message on top ────────────────────────────────────────────────────── */
// Greedy word wrap; a word longer than the line is split by characters.
function wrapText(ctx, text, maxW) {
  const lines = [];
  let line = '';
  const push = (word) => {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxW) { line = next; return; }
    if (line) lines.push(line);
    line = '';
    if (ctx.measureText(word).width <= maxW) { line = word; return; }
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ''; }
      line += ch;
    }
  };
  text.trim().split(/\s+/).forEach(push);
  if (line) lines.push(line);
  return lines;
}

// Largest font (up to 3 lines) that fits a circle on a 512px texture.
export function makeTextTexture(text, darkText) {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const maxW = S * 0.80;
  let fs = 88;
  let lines;
  for (; fs >= 28; fs -= 4) {
    ctx.font = `bold italic ${fs}px Georgia, serif`;
    lines = wrapText(ctx, text, maxW);
    if (lines.length <= 3 && lines.length * fs * 1.15 <= S * 0.62) break;
  }
  fs = Math.max(fs, 28);
  ctx.font = `bold italic ${fs}px Georgia, serif`;
  lines = wrapText(ctx, text, maxW).slice(0, 4);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = darkText ? 'rgba(100,30,10,0.25)' : 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 8; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 2;
  ctx.fillStyle = darkText ? '#8a1c0c' : '#fff4e0';
  const lh = fs * 1.15;
  const y0 = S / 2 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, S / 2, y0 + i * lh));

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Flat textured disc lying on the cream; part of the cake group so it turns
// with the cake. Replaced on its own when the text changes.
export function setCakeText(model, text) {
  const old = model.group.getObjectByName('cake-text');
  if (old) { model.group.remove(old); disposeObject(old); }
  if (!text || !text.trim() || model.cut) return;
  const size = model.radius * (model.isSquare ? 1.5 : 1.3);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({
      map: makeTextTexture(text, luminance(model.creamTop) > 140),
      transparent: true, roughness: 0.5, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2,
    }),
  );
  mesh.name = 'cake-text';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = model.topY + 0.004;
  model.group.add(mesh);
}

/* ── The cake ──────────────────────────────────────────────────────────── */
const snoise = (x, y, s = 1) => Math.sin(x * s * 2.1 + 0.5) * Math.cos(y * s * 1.7 + 1.3) * 0.5;

// Shared textures (built once, reused by every model) are not disposed.
export function disposeObject(root) {
  const free = (t) => { if (t && !t.userData?.shared) t.dispose(); };
  root.traverse((o) => {
    o.geometry?.dispose();
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
      if (!m) return;
      free(m.map); free(m.bumpMap); free(m.roughnessMap);
      m.dispose();
    });
  });
}

/* ── Procedural textures (no image downloads) ─────────────────────────── */
const hasDOM = typeof document !== 'undefined';
const TEX_UNIT = 0.35; // world units covered by one texture repeat
const texCache = {};

function canvasTexture(key, size, draw, { srgb = false } = {}) {
  if (key in texCache) return texCache[key];
  texCache[key] = null;
  if (!hasDOM) return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.shared = true;
  texCache[key] = tex;
  return tex;
}

// Sponge crumb: light base with irregular darker air holes.
const drawCrumb = (ctx, S) => {
  ctx.fillStyle = '#f4f4f4'; ctx.fillRect(0, 0, S, S);
  const rand = seededRandom('crumb');
  for (let i = 0; i < 3200; i++) {
    const x = rand() * S, y = rand() * S, r = 0.5 + rand() * rand() * 3.4;
    const v = (140 + rand() * 90) | 0;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (0.7 + rand() * 0.8), r, rand() * Math.PI, 0, TAU);
    ctx.fill();
  }
};
const crumbMap = () => canvasTexture('crumbMap', 256, drawCrumb, { srgb: true });
const crumbBump = () => canvasTexture('crumbBump', 256, drawCrumb);

// Spatula strokes on the cream coat: soft horizontal streaks.
const streakBump = () => canvasTexture('streak', 256, (ctx, S) => {
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, S, S);
  const rand = seededRandom('streak');
  for (let i = 0; i < 90; i++) {
    const y = rand() * S, h = 2 + rand() * 10, v = (100 + rand() * 60) | 0;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(0, y, S, h);
  }
});

// Warm halo around a candle flame.
const glowTexture = () => canvasTexture('glow', 128, (ctx, S) => {
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,220,150,1)');
  g.addColorStop(0.25, 'rgba(255,170,80,0.55)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
}, { srgb: true });

function scaleUV(geo, sx, sy) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  return geo;
}

const spongeMat = (color, cutFace = false) => new THREE.MeshStandardMaterial({
  color, roughness: 0.92,
  map: crumbMap(), bumpMap: crumbBump(), bumpScale: cutFace ? 3 : 1.5,
  side: cutFace ? THREE.DoubleSide : THREE.FrontSide,
  // Cut faces sit on the cream face behind them: draw them in front.
  polygonOffset: cutFace, polygonOffsetFactor: cutFace ? -2 : 0, polygonOffsetUnits: cutFace ? -2 : 0,
});

/* ── Piped cream rosettes ─────────────────────────────────────────────── */
// A star-nozzle swirl: a dome with 8 twisted ridges that narrows to a tip.
function rosetteGeometry() {
  const g = new THREE.SphereGeometry(1, 32, 12, 0, TAU, 0, Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r0 = Math.hypot(x, z);
    if (r0 < 1e-6) { p.setY(i, 1.25); continue; }
    const a = Math.atan2(z, x);
    const ridge = 1 + 0.24 * Math.cos(8 * a + y * 7) * (1 - y * 0.45);
    const r = r0 * ridge * (1 - 0.15 * y);
    p.setXYZ(i, (x / r0) * r, y * 1.25, (z / r0) * r);
  }
  g.computeVertexNormals();
  return g;
}

/* ── Cake stand ───────────────────────────────────────────────────────── */
const STAND_H = 0.3;
function buildStand(pr) {
  const stand = new THREE.Group();
  const ceramic = new THREE.MeshPhysicalMaterial({
    color: 0xfbf7f1, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1, side: THREE.DoubleSide,
  });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a85a, metalness: 1, roughness: 0.22 });
  const H = STAND_H;
  const profile = [
    [0, 0], [pr * 0.93, 0], [pr * 0.98, 0.010], [pr, 0.022], [pr + 0.008, 0.024],
    [pr + 0.006, 0.006], [pr * 0.97, -0.02], [pr * 0.6, -0.034], [0.11, -0.05],
    [0.065, -0.085], [0.05, -0.14], [0.056, -0.19], [0.085, -H + 0.06],
    [pr * 0.5, -H + 0.018], [pr * 0.53, -H + 0.006], [pr * 0.52, -H], [0, -H],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 96), ceramic);
  body.castShadow = true; body.receiveShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(pr + 0.004, 0.007, 10, 120), gold);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.022;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.009, 10, 48), gold);
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.19;
  const foot = new THREE.Mesh(new THREE.TorusGeometry(pr * 0.525, 0.006, 10, 96), gold);
  foot.rotation.x = Math.PI / 2; foot.position.y = -H + 0.008;
  // Invisible floor that only shows the soft shadow.
  const floor = new THREE.Mesh(new THREE.CircleGeometry(pr * 3, 48), new THREE.ShadowMaterial({ opacity: 0.18 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -H; floor.receiveShadow = true;
  stand.add(body, rim, ring, foot, floor);
  return stand;
}

/* ── Round body (optionally a wedge) ──────────────────────────────────── */
// Builds sponge layers, filling and cream from angle t0 over tl radians
// (CylinderGeometry angles: x = sin θ, z = cos θ). A partial body gets cut
// faces that show the layers inside.
function roundBody(target, o, t0, tl, tag) {
  const { radius: R, layerH, layers, gapH, totalH, fC, cC, cream } = o;
  const full = tl >= TAU - 1e-6;
  const seg = Math.max(8, Math.round(72 * tl / TAU));
  const spongeMats = [spongeMat(fC.mid), spongeMat(fC.base)];
  const fillMat = creamMat(fC.light, { roughness: 0.5 });

  for (let i = 0; i < layers; i++) {
    const geo = new THREE.CylinderGeometry(R, R * 1.01, layerH, seg, 4, false, t0, tl);
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v), vy = pos.getY(v), vz = pos.getZ(v);
      const r = Math.hypot(vx, vz);
      if (vy > layerH * 0.25 && r > R * 0.9) {
        const n = snoise(Math.atan2(vz, vx), i, 3) * 0.010;
        pos.setX(v, (vx / r) * (r + n)); pos.setZ(v, (vz / r) * (r + n));
      }
    }
    geo.computeVertexNormals();
    scaleUV(geo, (R * tl) / TEX_UNIT, layerH / TEX_UNIT);
    geo.translate(0, layerH / 2, 0);
    const sponge = new THREE.Mesh(geo, spongeMats[i % 2]);
    sponge.position.y = i * (layerH + gapH);
    sponge.castShadow = true; sponge.receiveShadow = true;
    tag(sponge, 'sponge', i);
    target.add(sponge);

    if (i < layers - 1) {
      const fg = new THREE.CylinderGeometry(R * 0.985, R * 0.985, gapH, seg, 1, false, t0, tl);
      fg.translate(0, gapH / 2, 0);
      const fm = new THREE.Mesh(fg, fillMat);
      fm.position.y = sponge.position.y + layerH;
      tag(fm, 'sponge', i + 0.5);
      target.add(fm);
    }
  }

  let creamSide = null, creamTopMat = null;
  if (cream) {
    creamSide = creamMat(cC.side, { roughness: 0.55, bumpMap: streakBump(), bumpScale: 1.4 });
    creamTopMat = creamMat(cC.top, { roughness: 0.42, clearcoat: 0.2, clearcoatRoughness: 0.45 });
    const coatH = totalH + 0.014; // reaches the top disc: no gap at the rim
    const sg = new THREE.CylinderGeometry(R + 0.014, R + 0.02, coatH, seg, 8, true, t0, tl);
    const p = sg.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const vx = p.getX(v), vy = p.getY(v), vz = p.getZ(v);
      const r = Math.hypot(vx, vz);
      if (r > 0) { const w = snoise(Math.atan2(vz, vx) * 3, vy * 5) * 0.008; p.setX(v, (vx / r) * (r + w)); p.setZ(v, (vz / r) * (r + w)); }
    }
    sg.computeVertexNormals();
    scaleUV(sg, ((R + 0.02) * tl) / TEX_UNIT, coatH / TEX_UNIT);
    const side = new THREE.Mesh(sg, creamSide);
    side.position.y = coatH / 2; side.castShadow = true; side.receiveShadow = true;
    tag(side, 'cream', layers + 0.3);
    target.add(side);

    const tg = new THREE.CircleGeometry(R + 0.016, seg + 8, t0 - Math.PI / 2, tl);
    const tp = tg.attributes.position;
    const rand = seededRandom('cream-top');
    for (let v = 0; v < tp.count; v++) tp.setZ(v, snoise(tp.getX(v), tp.getY(v), 6) * 0.010 + rand() * 0.003);
    tg.computeVertexNormals();
    const top = new THREE.Mesh(tg, creamTopMat);
    top.rotation.x = -Math.PI / 2; top.position.y = totalH + 0.01;
    top.receiveShadow = true;
    tag(top, 'cream', layers + 0.3);
    target.add(top);
  }

  if (full) return;

  // Cut faces at both ends of the wedge.
  const cutSponge = [spongeMat(fC.mid, true), spongeMat(fC.base, true)];
  const cutFill = creamMat(fC.light, { roughness: 0.45, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const coatFace = cream
    ? creamMat(cC.side, { roughness: 0.5, side: THREE.DoubleSide })
    : null;
  for (const theta of [t0, t0 + tl]) {
    const face = new THREE.Group();
    face.rotation.y = theta - Math.PI / 2;
    if (coatFace) {
      const cg = new THREE.PlaneGeometry(R + 0.018, totalH + 0.018);
      cg.translate((R + 0.018) / 2, (totalH + 0.018) / 2, 0);
      face.add(new THREE.Mesh(cg, coatFace));
    }
    for (let i = 0; i < layers; i++) {
      const g = scaleUV(new THREE.PlaneGeometry(R, layerH), R / TEX_UNIT, layerH / TEX_UNIT);
      g.translate(R / 2, i * (layerH + gapH) + layerH / 2, 0);
      face.add(new THREE.Mesh(g, cutSponge[i % 2]));
      if (i < layers - 1) {
        const fg = new THREE.PlaneGeometry(R * 0.985, gapH);
        fg.translate((R * 0.985) / 2, i * (layerH + gapH) + layerH + gapH / 2, 0);
        face.add(new THREE.Mesh(fg, cutFill));
      }
    }
    face.traverse((m) => { if (m.isMesh) m.receiveShadow = true; });
    tag(face, 'sponge', 0);
    target.add(face);
  }
}

/* ── Square body (optionally one rectangular part of it) ───────────────── */
const SQ_CUT = 0.36;   // half-width of the square cut, as a share of the half side
const SQ_DEPTH = 0.45; // where the cut ends (z), as a share of the half side
// Builds sponge layers, filling and cream for the rectangle x0..x1 × z0..z1
// of a square cake of half side R. Sides on the cake's outline get the cream
// coat; inner sides stay open and show the layers. `cutMode` uses a cream
// slab on top (the thin noisy sheet would show a gap at a cut).
function squareBody(target, o, [x0, x1], [z0, z1], tag, cutMode) {
  const { radius: R, layerH, layers, gapH, totalH, fC, cC, cream } = o;
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const edge = (v) => Math.abs(Math.abs(v) - R) < 1e-6;
  const spongeMats = [spongeMat(fC.mid), spongeMat(fC.base)];
  const fillMat = creamMat(fC.light, { roughness: 0.5 });
  for (let i = 0; i < layers; i++) {
    const geo = scaleUV(new THREE.BoxGeometry(w, layerH, d, 4, 2, 4), Math.max(w, d) / TEX_UNIT, layerH / TEX_UNIT);
    geo.translate(cx, layerH / 2, cz);
    const sponge = new THREE.Mesh(geo, spongeMats[i % 2]);
    sponge.position.y = i * (layerH + gapH);
    sponge.castShadow = true; sponge.receiveShadow = true;
    tag(sponge, 'sponge', i);
    target.add(sponge);
    if (i < layers - 1) {
      // Set back 2 % from the outline only, so it fills the cut face.
      const ix0 = edge(x0) ? x0 + R * 0.02 : x0, ix1 = edge(x1) ? x1 - R * 0.02 : x1;
      const iz0 = edge(z0) ? z0 + R * 0.02 : z0, iz1 = edge(z1) ? z1 - R * 0.02 : z1;
      const fg = new THREE.BoxGeometry(ix1 - ix0, gapH, iz1 - iz0);
      fg.translate((ix0 + ix1) / 2, gapH / 2, (iz0 + iz1) / 2);
      const fm = new THREE.Mesh(fg, fillMat);
      fm.position.y = sponge.position.y + layerH;
      tag(fm, 'sponge', i + 0.5);
      target.add(fm);
    }
  }
  if (!cream) return;

  const coat = new THREE.Group();
  const T = 0.014; // coat thickness
  const sideMat = creamMat(cC.side, { roughness: 0.55, bumpMap: streakBump(), bumpScale: 1.4 });
  const topMat = creamMat(cC.top, { roughness: 0.42, clearcoat: 0.2, clearcoatRoughness: 0.45 });
  const H = totalH + T;
  // Extends a span by the coat thickness where it meets the cake's corner.
  const span = (a, b) => [edge(a) ? a - T : a, edge(b) ? b + T : b];
  const panel = (len, px, pz, ry) => {
    const pg = scaleUV(new THREE.PlaneGeometry(len, H, 2, 8), len / TEX_UNIT, totalH / TEX_UNIT);
    const p = pg.attributes.position;
    // Noise along the cake's outline in world units, so neighbouring panels
    // of a cut cake bulge the same way where they meet (no seam).
    const along = (lx) => ry === 0 ? px + lx : ry === Math.PI ? -(px - lx) + 9 : ry > 0 ? -(pz - lx) + 17 : pz + lx + 23;
    for (let v = 0; v < p.count; v++) {
      const ends = Math.abs(Math.abs(p.getX(v)) - len / 2) < 1e-6;
      p.setZ(v, ends ? 0 : snoise(along(p.getX(v)), p.getY(v), 8) * 0.005);
    }
    pg.computeVertexNormals();
    const pm = new THREE.Mesh(pg, sideMat);
    pm.position.set(px, H / 2, pz); pm.rotation.y = ry; pm.castShadow = true;
    coat.add(pm);
  };
  const [sx0, sx1] = span(x0, x1), [sz0, sz1] = span(z0, z1);
  if (edge(z1)) panel(sx1 - sx0, (sx0 + sx1) / 2, z1 + T, 0);
  if (edge(z0)) panel(sx1 - sx0, (sx0 + sx1) / 2, z0 - T, Math.PI);
  if (edge(x1)) panel(sz1 - sz0, x1 + T, (sz0 + sz1) / 2, Math.PI / 2);
  if (edge(x0)) panel(sz1 - sz0, x0 - T, (sz0 + sz1) / 2, -Math.PI / 2);

  let top;
  if (cutMode) {
    const tg = new THREE.BoxGeometry(sx1 - sx0, 0.018, sz1 - sz0);
    tg.translate((sx0 + sx1) / 2, totalH + 0.009, (sz0 + sz1) / 2);
    top = new THREE.Mesh(tg, topMat);
  } else {
    const tg = new THREE.PlaneGeometry(sx1 - sx0, sz1 - sz0, 16, 16);
    const tp = tg.attributes.position;
    for (let v = 0; v < tp.count; v++) tp.setZ(v, snoise(tp.getX(v), tp.getY(v), 6) * 0.010);
    tg.computeVertexNormals();
    top = new THREE.Mesh(tg, topMat);
    top.rotation.x = -Math.PI / 2; top.position.set((sx0 + sx1) / 2, totalH + 0.01, (sz0 + sz1) / 2);
  }
  top.receiveShadow = true; top.castShadow = true;
  coat.add(top);
  tag(coat, 'cream', layers + 0.3);
  target.add(coat);
}

// Builds the cake group (bottom at y = 0, standing on the stand) and the
// stand group. state: { shape, size, filling, cream, decorations, hasText, cut }
// `cut` removes a slice (a wedge, or a rectangle on square cakes) and pulls it out, so the filling
// shows. Every part carries userData.role / order for the assembly animation.
export function buildCakeModel(state) {
  const { shape, size, filling, cream, decorations = [], hasText, cut = false } = state;
  const isSquare = isSquareShape(shape);
  const showCut = !!cut;
  const { radius, layerH, layers, gapH } = cakeDims(size?.weight_kg, isSquare);
  const fC = fillingPalette(filling);
  const cC = creamPalette(cream);
  const totalH = layers * layerH + (layers - 1) * gapH;
  const topY = cream ? totalH + 0.012 : totalH;
  const group = new THREE.Group();
  const parts = [];
  const tag = (obj, role, order) => { obj.userData.role = role; obj.userData.order = order; parts.push(obj); };

  const GAP = showCut && !isSquare ? Math.PI / 3.4 : 0;
  // Angle of a top position, in the cylinder convention (0 = towards +z).
  const inGap = (x, z) => showCut && (isSquare
    ? Math.abs(x) < SQ_CUT * radius + 0.04 && z > SQ_DEPTH * radius - 0.04
    : Math.abs(Math.atan2(x, z)) < GAP / 2 + 0.05);
  const o = { radius, layerH, layers, gapH, totalH, fC, cC, cream };

  /* Body */
  let slice = null;
  if (isSquare) {
    const R = radius;
    if (!showCut) {
      squareBody(group, o, [-R, R], [-R, R], tag, false);
    } else {
      // Three parts around a rectangular piece cut from the front edge
      // halfway in. The piece stands on the stand in front of the cake,
      // turned a little, so it reads as a separate serving.
      const hw = SQ_CUT * R, zc = SQ_DEPTH * R;
      squareBody(group, o, [-R, -hw], [-R, R], tag, true);
      squareBody(group, o, [hw, R], [-R, R], tag, true);
      squareBody(group, o, [-hw, hw], [-R, zc], tag, true);
      slice = new THREE.Group();
      const piece = new THREE.Group();
      squareBody(piece, o, [-hw, hw], [zc, R], () => {}, true);
      const cz = (zc + R) / 2;
      piece.position.z = -cz; // pivot at the piece's centre
      slice.add(piece);
      slice.position.z = R * 1.42;
      slice.rotation.y = -0.3;
      tag(slice, 'slice', layers + 2.6);
      group.add(slice);
    }
  } else {
    roundBody(group, o, GAP / 2, TAU - GAP, tag);
    if (showCut) {
      slice = new THREE.Group();
      roundBody(slice, o, -GAP / 2, GAP, () => {});
      slice.position.z = 0.06 + radius * 0.22;
      tag(slice, 'slice', layers + 2.6);
      group.add(slice);
    }
  }

  /* Drips (part of the cream) */
  if (cream) {
    const drips = new Instancer();
    const dripMaterial = () => creamMat(cC.drip, { roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    const dripPiece = () => ({ geometry: new THREE.CylinderGeometry(0.014, 0.008, 1, 8), material: dripMaterial() });
    const dripBall = () => ({ geometry: new THREE.SphereGeometry(0.017, 10, 8), material: dripMaterial() });
    const dr = seededRandom('drips');
    const n = isSquare ? 16 : 18;
    for (let d = 0; d < n; d++) {
      let x, z;
      if (isSquare) {
        const side = d % 4, k = Math.floor(d / 4), per = n / 4;
        const u = (((k + 0.5) / per) * 2 - 1) * radius * 0.9, e = radius + 0.016;
        [x, z] = [[u, e], [e, -u], [-u, -e], [-e, u]][side];
      } else {
        const a = (d / n) * TAU + (dr() - 0.5) * 0.25;
        x = Math.cos(a) * (radius + 0.017); z = Math.sin(a) * (radius + 0.017);
      }
      if (inGap(x, z)) continue;
      const h = 0.05 + dr() * 0.1;
      drips.add('drip', dripPiece, [x, totalH - h / 2, z], [0, 0, 0], [1, h, 1]);
      drips.add('dripBall', dripBall, [x, totalH - h - 0.008, z], [0, 0, 0], [1, 1.2, 1]);
    }
    const dg = new THREE.Group();
    drips.build(dg);
    tag(dg, 'cream', layers + 0.8);
    group.add(dg);
  }

  /* Piped borders: rosettes around the top edge and the base */
  if (cream) {
    const border = new Instancer();
    const rosette = () => ({ geometry: rosetteGeometry(), material: creamMat(cC.top, { roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.4 }) });
    const ring = (y, s, inset, step) => {
      if (isSquare) {
        const e = radius - inset;
        const count = Math.max(4, Math.round((2 * e) / step));
        for (let side = 0; side < 4; side++) {
          for (let k = 0; k < count; k++) {
            const u = -e + (2 * e * k) / count;
            const [x, z] = [[u, e], [e, -u], [-u, -e], [-e, u]][side];
            if (inGap(x, z)) continue;
            border.add('rosette', rosette, [x, y, z], [0, k * 0.7, 0], [s, s, s]);
          }
        }
      } else {
        const rr = radius - inset;
        const count = Math.max(10, Math.round((TAU * rr) / step));
        for (let k = 0; k < count; k++) {
          const a = (k / count) * TAU;
          const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
          if (inGap(x, z)) continue;
          border.add('rosette', rosette, [x, y, z], [0, a * 3, 0], [s, s, s]);
        }
      }
    };
    ring(topY - 0.01, 0.058, 0.045, 0.092);
    ring(0, 0.05, -0.045, 0.082);
    const bg = new THREE.Group();
    border.build(bg);
    tag(bg, 'border', layers + 1.2);
    group.add(bg);
  }

  /* Decorations. With a message on top they keep to an outer ring. */
  const maxR = radius - (cream ? 0.09 : 0.05);
  const minR = hasText && !showCut ? radius * 0.55 : 0;
  decorations.forEach((deco, di) => {
    const inst = new Instancer();
    const rand = seededRandom(`deco-${deco.id}-${deco.name}`);
    const kind = presetKey('decorations', deco);
    if (kind === 'fruits') {
      for (let i = 0; i < 6; i++) { const [x, z] = spot(rand, Math.max(minR, maxR * 0.25), maxR); addStrawberry(inst, rand, x, topY, z); }
      for (let i = 0; i < 3; i++) { const [x, z] = spot(rand, minR, maxR - 0.04); addOrangeSlice(inst, x, topY, z); }
    } else if (kind === 'berries') {
      for (let i = 0; i < 20; i++) { const [x, z] = spot(rand, minR, maxR + 0.01); addBlueberry(inst, x, topY, z); }
      for (let i = 0; i < 3; i++) { const [x, z] = spot(rand, Math.max(minR, 0.08), maxR); addStrawberry(inst, rand, x, topY, z); }
    } else if (kind === 'chocolate_pieces') {
      addChocolate(inst, rand, topY, minR, maxR);
    } else if (kind === 'figures') {
      addFlowers(inst, hasText ? radius * 0.72 : (radius - 0.1) * 0.6, topY);
      addSprinkles(inst, rand, topY, minR, maxR + 0.02, 60);
    } else {
      addSprinkles(inst, rand, topY, minR, maxR + 0.02, 80);
    }
    inst.filter((it) => !inGap(it.pos[0], it.pos[2]));
    const g = new THREE.Group();
    inst.build(g);
    tag(g, 'deco', layers + 1.8 + di * 0.35);
    group.add(g);
  });

  /* Candles (once a size is chosen), with a glowing flame each. */
  const flames = [];
  let candleTop = topY;
  if (size) {
    const candles = new Instancer();
    const cg = new THREE.Group();
    const colors = [0xff4f7b, 0x4fb3ff, 0xffb02e, 0x7bd14f, 0xc77dff];
    const count = Math.min(layers + 1, 5);
    const ringR = radius * (hasText && !showCut ? 0.8 : 0.46);
    const flameGeo = new THREE.LatheGeometry(
      [[0, 0], [0.012, 0.016], [0.015, 0.034], [0.009, 0.053], [0, 0.066]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
    const flameMat = std(0xffe08a, { emissive: 0xff6a00, emissiveIntensity: 1.2, roughness: 0.1, transparent: true, opacity: 0.92 });
    const glow = glowTexture();
    const glowMat = glow ? new THREE.SpriteMaterial({ map: glow, color: 0xffb066, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }) : null;
    for (let c = 0; c < count; c++) {
      const a = (c / count) * TAU + Math.PI / count;
      const x = Math.sin(a) * ringR, z = Math.cos(a) * ringR;
      if (inGap(x, z)) continue;
      const h = 0.12 + (c % 3) * 0.022;
      candles.add('candle', PIECES.candle, [x, topY + h / 2, z], [0, 0, 0], [1, h, 1], colors[c % 5]);
      candles.add('wick', PIECES.wick, [x, topY + h + 0.010, z]);
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(x, topY + h + 0.020, z);
      if (glowMat) {
        const halo = new THREE.Sprite(glowMat);
        halo.scale.setScalar(0.17); halo.position.y = 0.03;
        flame.add(halo);
      }
      cg.add(flame);
      flames.push(flame);
      candleTop = Math.max(candleTop, topY + h + 0.09);
    }
    candles.build(cg);
    tag(cg, 'candle', layers + 3.2);
    group.add(cg);
  }

  // Stand: top surface at y = 0, where the cake stands.
  const pr = isSquare ? radius * (showCut ? 1.66 : 1.55) + 0.12 : radius * 1.18 + 0.12;
  const plate = buildStand(pr);

  for (const p of parts) p.userData.baseY = p.position.y;

  return {
    group, plate, flames, parts, slice,
    radius, isSquare, topY, cut: showCut, creamTop: cream ? cC.top : fC.mid,
    // What the camera has to keep in view.
    bounds: { radius: pr + 0.02, height: candleTop, bottom: -STAND_H },
  };
}
