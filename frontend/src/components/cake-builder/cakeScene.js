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
  buttercream:     { top: 0xfff5dc, side: 0xffeebb, drip: 0xffd980 },
  chocolate_cream: { top: 0x2a0e04, side: 0x3d1608, drip: 0x1a0803 },
  vanilla_cream:   { top: 0xfffce8, side: 0xfff7c8, drip: 0xffee88 },
  default:         { top: 0xfff5dc, side: 0xffeebb, drip: 0xffd980 },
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
  color, sheen: 0.6, sheenRoughness: 0.45, sheenColor: 0xffffff, ...opts,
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

  build(group) {
    const color = new THREE.Color();
    for (const { make, items } of this.kinds.values()) {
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
    return { geometry: new THREE.LatheGeometry(pts, 16), material: std(0xcc1122, { roughness: 0.45, metalness: 0.05 }) };
  },
  seed: () => ({ geometry: new THREE.SphereGeometry(0.005, 4, 4), material: std(0xffee88, { roughness: 0.8 }) }),
  leaf: () => ({ geometry: new THREE.PlaneGeometry(0.020, 0.034), material: std(0x228833, { roughness: 0.8, side: THREE.DoubleSide }) }),
  orangeRind: () => ({ geometry: new THREE.CylinderGeometry(0.065, 0.065, 0.020, 32), material: std(0xff7700, { roughness: 0.5 }) }),
  orangeFlesh: () => ({ geometry: new THREE.CylinderGeometry(0.054, 0.054, 0.022, 32), material: std(0xffaa22, { roughness: 0.4 }) }),
  orangeSegment: () => ({ geometry: new THREE.BoxGeometry(0.003, 0.024, 0.05), material: std(0xffcc44, { roughness: 0.6 }) }),
  blueberry: () => {
    const g = new THREE.SphereGeometry(0.027, 12, 12);
    g.scale(1, 0.84, 1);
    return { geometry: g, material: std(0x3a1a6e, { roughness: 0.22, metalness: 0.18 }) };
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
  if (!text || !text.trim()) return;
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

export function disposeObject(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m?.map?.dispose(); m?.dispose(); });
  });
}

// Builds the cake group (bottom at y = 0) and the plate group.
// state: { shape, size, filling, cream, decorations, hasText }
export function buildCakeModel(state) {
  const { shape, size, filling, cream, decorations = [], hasText } = state;
  const isSquare = isSquareShape(shape);
  const { radius, layerH, layers, gapH } = cakeDims(size?.weight_kg, isSquare);
  const fC = fillingPalette(filling);
  const cC = creamPalette(cream);
  const totalH = layers * layerH + (layers - 1) * gapH;
  const group = new THREE.Group();
  const inst = new Instancer();

  // Sponge layers with filling between them.
  const spongeMats = [std(fC.mid, { roughness: 0.88 }), std(fC.base, { roughness: 0.88 })];
  const fillMat = std(fC.light, { roughness: 0.55 });
  for (let i = 0; i < layers; i++) {
    let geo;
    if (isSquare) {
      geo = new THREE.BoxGeometry(radius * 2, layerH, radius * 2, 4, 2, 4);
    } else {
      geo = new THREE.CylinderGeometry(radius, radius * 1.02, layerH, 64, 4);
      const pos = geo.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v), vy = pos.getY(v), vz = pos.getZ(v);
        const r = Math.hypot(vx, vz);
        if (vy > layerH * 0.25 && r > 0) {
          const n = snoise(Math.atan2(vz, vx), i, 3) * 0.011;
          pos.setX(v, (vx / r) * (r + n)); pos.setZ(v, (vz / r) * (r + n));
        }
      }
      geo.computeVertexNormals();
    }
    geo.translate(0, layerH / 2, 0);
    const sponge = new THREE.Mesh(geo, spongeMats[i % 2]);
    sponge.position.y = i * (layerH + gapH);
    sponge.castShadow = true; sponge.receiveShadow = true;
    group.add(sponge);

    if (i < layers - 1) {
      const fillGeo = isSquare
        ? new THREE.BoxGeometry(radius * 1.96, gapH, radius * 1.96)
        : new THREE.CylinderGeometry(radius * 0.98, radius * 0.98, gapH, 64);
      fillGeo.translate(0, gapH / 2, 0);
      const fm = new THREE.Mesh(fillGeo, fillMat);
      fm.position.y = sponge.position.y + layerH;
      group.add(fm);
    }
  }

  // Cream coat, top and drips.
  const topY = cream ? totalH + 0.012 : totalH;
  if (cream) {
    const sideMat = creamMat(cC.side, { roughness: 0.55 });
    const topMat = creamMat(cC.top, { roughness: 0.45, clearcoat: 0.15, clearcoatRoughness: 0.5 });
    if (isSquare) {
      const pw = radius * 2 + 0.028;
      [[0, radius + 0.014, 0], [0, -(radius + 0.014), Math.PI], [radius + 0.014, 0, Math.PI / 2], [-(radius + 0.014), 0, -Math.PI / 2]]
        .forEach(([px, pz, ry]) => {
          const pg = new THREE.PlaneGeometry(pw, totalH, 2, 8);
          const p = pg.attributes.position;
          for (let v = 0; v < p.count; v++) p.setZ(v, snoise(p.getX(v), p.getY(v), 8) * 0.006);
          pg.computeVertexNormals();
          const pm = new THREE.Mesh(pg, sideMat);
          pm.position.set(px, totalH / 2, pz); pm.rotation.y = ry;
          group.add(pm);
        });
    } else {
      const sg = new THREE.CylinderGeometry(radius + 0.013, radius + 0.019, totalH, 64, 6, true);
      const p = sg.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const vx = p.getX(v), vy = p.getY(v), vz = p.getZ(v);
        const r = Math.hypot(vx, vz);
        if (r > 0) { const w = snoise(Math.atan2(vz, vx) * 3, vy * 5) * 0.010; p.setX(v, (vx / r) * (r + w)); p.setZ(v, (vz / r) * (r + w)); }
      }
      sg.computeVertexNormals();
      const side = new THREE.Mesh(sg, sideMat);
      side.position.y = totalH / 2;
      group.add(side);
    }
    const tg = isSquare
      ? new THREE.PlaneGeometry(radius * 2 + 0.024, radius * 2 + 0.024, 16, 16)
      : new THREE.CircleGeometry(radius + 0.013, 64);
    const rand = seededRandom('cream-top');
    const tp = tg.attributes.position;
    for (let v = 0; v < tp.count; v++) tp.setZ(v, tp.getZ(v) + snoise(tp.getX(v), tp.getY(v), 6) * 0.014 + rand() * 0.004);
    tg.computeVertexNormals();
    const top = new THREE.Mesh(tg, topMat);
    top.rotation.x = -Math.PI / 2; top.position.y = totalH + 0.009;
    top.receiveShadow = true;
    group.add(top);

    const dripMaterial = () => creamMat(cC.drip, { roughness: 0.32, clearcoat: 0.4, clearcoatRoughness: 0.3 });
    const dripPiece = () => ({ geometry: new THREE.CylinderGeometry(0.014, 0.007, 1, 8), material: dripMaterial() });
    const dripBall = () => ({ geometry: new THREE.SphereGeometry(0.016, 8, 8), material: dripMaterial() });
    const dr = seededRandom('drips');
    for (let d = 0; d < 12; d++) {
      const a = (d / 12) * TAU + (dr() - 0.5) * 0.3;
      const rr = radius + (isSquare ? 0.007 : 0.010);
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const h = 0.05 + dr() * 0.09;
      inst.add('drip', dripPiece, [x, totalH - h / 2, z], [0, 0, 0], [1, h, 1]);
      inst.add('dripBall', dripBall, [x, totalH - h - 0.010, z]);
    }
  }

  // Decorations. With a message on top they keep to an outer ring.
  const maxR = radius - 0.06;
  const minR = hasText ? radius * 0.55 : 0;
  decorations.forEach((deco) => {
    const rand = seededRandom(`deco-${deco.id}-${deco.name}`);
    const kind = presetKey('decorations', deco);
    if (kind === 'fruits') {
      for (let i = 0; i < 5; i++) { const [x, z] = spot(rand, Math.max(minR, maxR * 0.25), maxR); addStrawberry(inst, rand, x, topY, z); }
      for (let i = 0; i < 2; i++) { const [x, z] = spot(rand, minR, maxR - 0.04); addOrangeSlice(inst, x, topY, z); }
    } else if (kind === 'berries') {
      for (let i = 0; i < 16; i++) { const [x, z] = spot(rand, minR, maxR + 0.01); addBlueberry(inst, x, topY, z); }
      for (let i = 0; i < 3; i++) { const [x, z] = spot(rand, Math.max(minR, 0.08), maxR); addStrawberry(inst, rand, x, topY, z); }
    } else if (kind === 'chocolate_pieces') {
      addChocolate(inst, rand, topY, minR, maxR);
    } else if (kind === 'figures') {
      addFlowers(inst, hasText ? radius * 0.75 : (radius - 0.1) * 0.62, topY);
      addSprinkles(inst, rand, topY, minR, maxR + 0.02, 50);
    } else {
      addSprinkles(inst, rand, topY, minR, maxR + 0.02, 70);
    }
  });

  // Candles (once a size is chosen). The flames are separate meshes because
  // the animation flickers each one.
  const flames = [];
  let candleTop = topY;
  if (size) {
    const colors = [0xff4455, 0x44aaff, 0xffaa00, 0x88ee44, 0xff88dd];
    const count = Math.min(layers + 1, 5);
    const ringR = radius * (hasText ? 0.78 : 0.46);
    const flameGeo = new THREE.LatheGeometry(
      [[0, 0], [0.012, 0.016], [0.015, 0.034], [0.009, 0.053], [0, 0.066]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
    const flameMat = std(0xffdd00, { emissive: 0xff5500, emissiveIntensity: 0.9, roughness: 0.1, transparent: true, opacity: 0.9 });
    for (let c = 0; c < count; c++) {
      const a = (c / count) * TAU + (hasText ? Math.PI / count : 0);
      const x = Math.cos(a) * ringR, z = Math.sin(a) * ringR;
      const h = 0.12 + (c % 3) * 0.022;
      inst.add('candle', PIECES.candle, [x, topY + h / 2, z], [0, 0, 0], [1, h, 1], colors[c % 5]);
      inst.add('wick', PIECES.wick, [x, topY + h + 0.010, z]);
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(x, topY + h + 0.020, z);
      group.add(flame);
      flames.push(flame);
      candleTop = Math.max(candleTop, topY + h + 0.09);
    }
  }

  inst.build(group);

  // Plate: top surface at y = 0, where the cake stands.
  const plate = new THREE.Group();
  const pr = isSquare ? radius * 1.62 : radius * 1.12 + 0.08;
  // Glazed ceramic: flat well, raised lip, a foot underneath (lathe profile).
  const ceramic = new THREE.MeshPhysicalMaterial({
    color: 0xfbf7f1, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide,
  });
  const profile = [
    [0, 0], [pr * 0.9, 0], [pr * 0.96, 0.012], [pr, 0.03], [pr + 0.012, 0.034], [pr + 0.016, 0.026],
    [pr * 0.96, 0.002], [pr * 0.9, -0.018], [pr * 0.62, -0.026], [pr * 0.6, -0.044], [pr * 0.56, -0.046], [0, -0.03],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const dish = new THREE.Mesh(new THREE.LatheGeometry(profile, 96), ceramic);
  dish.receiveShadow = true; dish.castShadow = true;
  // Invisible floor that only shows the soft shadow of the plate and cake.
  const floor = new THREE.Mesh(new THREE.CircleGeometry(pr * 2.6, 48), new THREE.ShadowMaterial({ opacity: 0.16 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.046; floor.receiveShadow = true;
  plate.add(dish, floor);

  return {
    group, plate, flames,
    radius, isSquare, topY, creamTop: cream ? cC.top : fC.mid,
    // What the camera has to keep in view.
    bounds: { radius: Math.max(pr, radius + 0.05), height: candleTop },
  };
}
