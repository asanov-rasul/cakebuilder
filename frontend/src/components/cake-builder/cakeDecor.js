// Decorations on top of the cake and the piped cream pieces (rosettes,
// shells, meringue kisses, flowers). Every repeated piece goes through an
// Instancer; each piece's shape is built once per model.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import digitsFont from './digitsFont.json';
import {
  TAU, std, creamMat, glazeMat, seededRandom, blobTexture, contactShadowMat,
} from './cakeMaterials';

/* ── Piped cream shapes ───────────────────────────────────────────────── */
// A star-nozzle swirl: a dome with twisted ridges that narrows to a tip.
// rosette: low and wide; kiss (meringue): tall with a sharp tip.
export function swirlGeometry({ ridges = 8, twist = 7, height = 1.25, depth = 0.24, taper = 0.15, tip = 1 } = {}) {
  const g = new THREE.SphereGeometry(1, 32, 14, 0, TAU, 0, Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r0 = Math.hypot(x, z);
    if (r0 < 1e-6) { p.setY(i, height); continue; }
    const a = Math.atan2(z, x);
    const ridge = 1 + depth * Math.cos(ridges * a + y * twist) * (1 - y * 0.45);
    const r = r0 * ridge * (1 - taper * y) * (tip === 1 ? 1 : Math.pow(r0, tip - 1));
    p.setXYZ(i, (x / r0) * r, y * height, (z / r0) * r);
  }
  g.computeVertexNormals();
  return g;
}
export const rosetteGeometry = () => swirlGeometry();

// Shell border piece: a ribbed teardrop whose tail points along +z, so
// overlapping shells form the classic chain.
export function shellGeometry() {
  const g = new THREE.SphereGeometry(1, 28, 12, 0, TAU, 0, Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const tail = Math.max(0, z);
    const k = 1 - tail * 0.6;
    const a = Math.atan2(x, -z + 1.2);
    const rib = 1 + 0.14 * Math.cos(a * 14) * (1 - y);
    x *= k * rib; y *= k * 0.9; z = z > 0 ? z * 1.8 : z * 0.9;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/* ── Contact shading ──────────────────────────────────────────────────── */
// A soft dark spot under a piece where it touches the cream, so it sits on
// the cake instead of floating over it.
const blobPiece = (opacity) => () => ({
  geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  material: contactShadowMat(blobTexture(), opacity),
  shadow: false,
});
const BLOB = blobPiece(0.3);
export function addBlob(inst, x, y, z, size, key = 'blob', make = BLOB) {
  if (!blobTexture()) return; // no canvas (tests)
  inst.add(key, make, [x, y + 0.002, z], [0, 0, 0], [size, 1, size]);
}

/* ── Small helpers ────────────────────────────────────────────────────── */
// A point on the top, uniform over the ring between minR and maxR.
export function spot(rand, minR, maxR) {
  const a = rand() * TAU;
  const r = Math.sqrt(minR * minR + rand() * (maxR * maxR - minR * minR));
  return [Math.cos(a) * r, Math.sin(a) * r];
}

function starShape(points, rOut, rIn) {
  const s = new THREE.Shape();
  for (let i = 0; i <= points * 2; i++) {
    const r = i % 2 ? rIn : rOut, a = (i / (points * 2)) * TAU;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

// A leaf lying in the xz plane, base at the origin, tip towards +z, folded
// along the midrib and curling up at the tip.
function leafGeometry(L, W, fold = 0.35, curl = 0.25) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(W * 1.1, L * 0.25, W * 0.9, L * 0.75, 0, L);
  s.bezierCurveTo(-W * 0.9, L * 0.75, -W * 1.1, L * 0.25, 0, 0);
  const g = new THREE.ShapeGeometry(s, 10);
  // Extra rows so the fold and the curl bend smoothly.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const t = y / L;
    p.setXYZ(i, x, Math.abs(x) * fold + t * t * L * curl, y);
  }
  g.computeVertexNormals();
  return g;
}

/* ── Pieces ───────────────────────────────────────────────────────────── */
const fresh = (color, opts = {}) => new THREE.MeshPhysicalMaterial({
  color, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.25, ...opts,
});
const goldMat = (rough = 0.22) => std(0xe0b060, { metalness: 1, roughness: rough });

export const PIECES = {
  strawberry: () => {
    const pts = [[0, 0], [0.022, 0.012], [0.042, 0.034], [0.05, 0.06], [0.047, 0.086], [0.036, 0.106], [0.018, 0.118], [0, 0.121]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const g = new THREE.LatheGeometry(pts, 24);
    // Shallow dimples between the seeds.
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
      if (r < 1e-5) continue;
      const d = 1 - 0.03 * Math.max(0, Math.sin(Math.atan2(z, x) * 9) * Math.sin(y * 160));
      p.setX(i, x * d); p.setZ(i, z * d);
    }
    g.computeVertexNormals();
    return { geometry: g, material: fresh(0xcf1530, { roughness: 0.32, sheen: 0.4, sheenColor: 0xff8090 }) };
  },
  seed: () => {
    const g = new THREE.SphereGeometry(0.0045, 5, 4);
    g.scale(0.7, 1.3, 0.7);
    return { geometry: g, material: std(0xe8c25a, { roughness: 0.6 }), shadow: false };
  },
  calyx: () => {
    const g = new THREE.ShapeGeometry(starShape(6, 0.032, 0.009), 1);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)); p.setY(i, -r * r * 9); }
    g.computeVertexNormals();
    return { geometry: g, material: std(0x3f8f2f, { roughness: 0.55, side: THREE.DoubleSide }) };
  },
  stem: () => ({ geometry: new THREE.CylinderGeometry(0.0025, 0.003, 0.016, 5), material: std(0x4a7a2a, { roughness: 0.7 }) }),
  raspberry: () => {
    const parts = [];
    const R = 0.026;
    for (let j = 0; j < 6; j++) {
      const phi = 0.25 + (j / 5) * 1.75;
      const n = Math.max(5, Math.round((TAU * Math.sin(phi) * R) / 0.0145));
      for (let k = 0; k < n; k++) {
        const th = (k / n) * TAU + j * 0.4;
        const s = new THREE.SphereGeometry(0.0085, 7, 5);
        s.translate(Math.sin(phi) * Math.cos(th) * R, 0.026 + Math.cos(phi) * R * 1.15, Math.sin(phi) * Math.sin(th) * R);
        parts.push(s);
      }
    }
    const top = new THREE.SphereGeometry(0.009, 7, 5); top.translate(0, 0.026 + R * 1.2, 0); parts.push(top);
    const g = mergeGeometries(parts);
    parts.forEach((x) => x.dispose());
    return { geometry: g, material: fresh(0xb5173f, { roughness: 0.3, sheen: 0.6, sheenColor: 0xff7aa0, sheenRoughness: 0.5 }) };
  },
  blueberry: () => {
    const g = new THREE.SphereGeometry(0.027, 16, 12);
    g.scale(1, 0.84, 1);
    // Dusty bloom: matt surface with a pale blue velvet sheen.
    return { geometry: g, material: new THREE.MeshPhysicalMaterial({ color: 0x2b2058, roughness: 0.62, sheen: 1, sheenColor: 0xa9b8e6, sheenRoughness: 0.55 }) };
  },
  blueberryCrown: () => {
    const g = new THREE.ShapeGeometry(starShape(5, 0.009, 0.004), 1);
    g.rotateX(-Math.PI / 2);
    return { geometry: g, material: std(0x1a1030, { roughness: 0.9, side: THREE.DoubleSide }), shadow: false };
  },
  orangeRind: () => ({ geometry: new THREE.CylinderGeometry(0.065, 0.065, 0.020, 32), material: fresh(0xff7700, { roughness: 0.45 }) }),
  orangeFlesh: () => ({ geometry: new THREE.CylinderGeometry(0.056, 0.056, 0.022, 32), material: fresh(0xffaa22, { roughness: 0.25, clearcoat: 1, transmission: 0 }) }),
  orangeSegment: () => ({ geometry: new THREE.BoxGeometry(0.003, 0.024, 0.052), material: std(0xffd677, { roughness: 0.6 }), shadow: false }),
  mintLeaf: () => ({
    geometry: leafGeometry(0.05, 0.017),
    material: new THREE.MeshPhysicalMaterial({ color: 0x3e8e35, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3, sheen: 0.4, sheenColor: 0x9fd88a, side: THREE.DoubleSide }),
  }),
  sprinkle: () => ({ geometry: new THREE.CapsuleGeometry(0.0065, 0.022, 3, 6), material: std(0xffffff, { roughness: 0.35 }) }),
  shard: () => {
    // Snapped chocolate plate: straight base, jagged top edge.
    const s = new THREE.Shape();
    s.moveTo(-0.5, -0.5); s.lineTo(0.5, -0.5); s.lineTo(0.5, 0.3);
    const rand = seededRandom('shard');
    for (let i = 1; i < 7; i++) s.lineTo(0.5 - i / 6, 0.32 + (rand() - 0.3) * 0.36);
    s.lineTo(-0.5, -0.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.007, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, -0.0035);
    return { geometry: g, material: glazeMat(0xffffff, { roughness: 0.22, clearcoat: 0.7 }) };
  },
  chocolateBall: () => ({ geometry: new THREE.SphereGeometry(0.020, 12, 10), material: glazeMat(0x2a0e04, { metalness: 0.15 }) }),
  petal: () => {
    // Piped petal: elongated dome with a crease down the middle.
    const g = new THREE.SphereGeometry(1, 14, 8, 0, TAU, 0, Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const crease = 1 - 0.45 * Math.exp(-(x * x) / 0.05) * (z > 0 ? 1 : 0.3);
      p.setXYZ(i, x * 0.019, y * 0.011 * crease, (z + 1) * 0.018);
    }
    g.computeVertexNormals();
    return { geometry: g, material: creamMat(0xffffff, { roughness: 0.5 }) };
  },
  pearl: () => ({ geometry: new THREE.SphereGeometry(0.0055, 10, 8), material: std(0xffffff, { metalness: 0.6, roughness: 0.25 }) }),
  flowerCentre: () => ({ geometry: new THREE.SphereGeometry(0.019, 10, 8), material: std(0xffe066, { roughness: 0.5 }) }),
  macShell: () => {
    const prof = [[0, 0], [0.033, 0], [0.036, 0.003], [0.035, 0.007], [0.032, 0.011], [0.024, 0.017], [0.012, 0.0205], [0, 0.0215]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const top = new THREE.LatheGeometry(prof, 32);
    // Ruffled "feet" at the base of each shell.
    const p = top.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
      if (r < 1e-5 || y > 0.008) continue;
      const k = 1 + 0.05 * Math.sin(Math.atan2(z, x) * 29) * Math.sin(y * 400);
      p.setX(i, x * k); p.setZ(i, z * k);
    }
    top.translate(0, 0.0055, 0);
    const bottom = top.clone().rotateX(Math.PI);
    const g = mergeGeometries([top, bottom]);
    top.dispose(); bottom.dispose();
    g.computeVertexNormals();
    return { geometry: g, material: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.55, sheen: 0.5, sheenColor: 0xffffff, sheenRoughness: 0.7 }) };
  },
  macFill: () => ({ geometry: new THREE.CylinderGeometry(0.031, 0.031, 0.011, 28), material: creamMat(0xffffff, { roughness: 0.5 }) }),
  kiss: () => {
    const g = swirlGeometry({ ridges: 7, twist: 9, height: 1.9, depth: 0.2, taper: 0.1, tip: 1.6 });
    // Toasted tip: vertex colour from white to golden brown towards the top.
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const base = new THREE.Color(0xffffff), toast = new THREE.Color(0xd9a066), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const t = THREE.MathUtils.smoothstep(p.getY(i) / 1.9, 0.55, 1);
      c.copy(base).lerp(toast, t * 0.8);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return { geometry: g, material: creamMat(0xffffff, { roughness: 0.6, vertexColors: true }) };
  },
  goldLeaf: () => {
    const g = new THREE.CircleGeometry(1, 11);
    const p = g.attributes.position;
    const rand = seededRandom('gold-leaf');
    for (let i = 1; i < p.count; i++) {
      const k = 0.6 + rand() * 0.6;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, (rand() - 0.5) * 0.35);
    }
    g.computeVertexNormals();
    return { geometry: g, material: std(0xf0c46a, { metalness: 1, roughness: 0.28, side: THREE.DoubleSide }), shadow: false };
  },
  glitter: () => ({ geometry: new THREE.CircleGeometry(1, 6), material: std(0xffffff, { metalness: 1, roughness: 0.08, side: THREE.DoubleSide }), shadow: false }),
  dragee: () => ({ geometry: new THREE.SphereGeometry(0.0075, 12, 10), material: goldMat(0.15) }),
};

/* ── Decorations by kind ──────────────────────────────────────────────── */
function addStrawberry(inst, rand, x, y, z, s = 1) {
  const turn = rand() * TAU;
  inst.add('strawberry', PIECES.strawberry, [x, y, z], [0, turn, 0], s);
  for (let k = 0; k < 18; k++) {
    const phi = 0.25 + rand() * 1.1, theta = rand() * TAU;
    const r = 0.047 * Math.sin(phi) * s;
    inst.add('seed', PIECES.seed, [x + r * Math.cos(theta), y + 0.056 * (1 - Math.cos(phi)) * s + 0.004, z + r * Math.sin(theta)],
      [Math.sin(theta) * 0.6, 0, -Math.cos(theta) * 0.6], s);
  }
  inst.add('calyx', PIECES.calyx, [x, y + 0.121 * s, z], [0, turn, 0], s);
  inst.add('stem', PIECES.stem, [x, y + 0.128 * s, z], [0.3, turn, 0], s);
  addBlob(inst, x, y, z, 0.11 * s);
}

function addRaspberry(inst, rand, x, y, z) {
  inst.add('raspberry', PIECES.raspberry, [x, y - 0.004, z], [0, rand() * TAU, 0], 0.9 + rand() * 0.2);
  addBlob(inst, x, y, z, 0.08);
}

function addOrangeSlice(inst, x, y, z) {
  inst.add('orangeRind', PIECES.orangeRind, [x, y + 0.010, z]);
  inst.add('orangeFlesh', PIECES.orangeFlesh, [x, y + 0.011, z]);
  for (let s = 0; s < 8; s++) inst.add('orangeSegment', PIECES.orangeSegment, [x, y + 0.012, z], [0, (s / 8) * TAU, 0]);
  addBlob(inst, x, y, z, 0.17);
}

function addBlueberry(inst, rand, x, y, z) {
  const R = 0.027 * 0.84;
  const s = 0.85 + rand() * 0.3;
  inst.add('blueberry', PIECES.blueberry, [x, y + R * s, z], [rand() * 0.4, rand() * TAU, 0], s);
  inst.add('blueberryCrown', PIECES.blueberryCrown, [x, y + 2 * R * s + 0.0005, z], [0, rand() * TAU, 0], s);
  addBlob(inst, x, y, z, 0.06 * s);
}

// A sprig: two pairs of leaves and a small top pair, lying on the cream.
function addMint(inst, rand, x, y, z, s = 1) {
  const dir = rand() * TAU;
  const leaves = [[0, 1], [Math.PI * 0.62, 0.95], [-Math.PI * 0.62, 0.95], [Math.PI * 0.25, 0.7], [-Math.PI * 0.25, 0.7]];
  for (const [a, k] of leaves) {
    inst.add('mintLeaf', PIECES.mintLeaf, [x, y + 0.006, z], [-0.25 - rand() * 0.2, dir + a, 0, 'YXZ'], s * k);
  }
  addBlob(inst, x, y, z, 0.09 * s);
}

const SPRINKLE_COLORS = [0xff3366, 0x33aaff, 0xffcc00, 0x66dd44, 0xff8800, 0xcc44ff, 0xff66aa, 0x00ccee];
function addSprinkles(inst, rand, y, minR, maxR, count) {
  for (let i = 0; i < count; i++) {
    const [x, z] = spot(rand, minR, maxR);
    inst.add('sprinkle', PIECES.sprinkle, [x, y + 0.007, z],
      [Math.PI / 2 + (rand() - 0.5) * 0.3, rand() * TAU, 0, 'YXZ'], 1,
      SPRINKLE_COLORS[Math.floor(rand() * SPRINKLE_COLORS.length)]);
  }
}

const GLITTER_COLORS = [0xf3c86b, 0xf3c86b, 0xe8e8f0, 0xf5a3c0];
function addGlitter(inst, rand, y, minR, maxR, count, colors = GLITTER_COLORS) {
  for (let i = 0; i < count; i++) {
    const [x, z] = spot(rand, minR, maxR);
    inst.add('glitter', PIECES.glitter, [x, y + 0.004 + rand() * 0.003, z],
      [-Math.PI / 2 + (rand() - 0.5) * 1.2, rand() * TAU, (rand() - 0.5) * 1.2], 0.0035 + rand() * 0.003,
      colors[Math.floor(rand() * colors.length)]);
  }
}

function addChocolate(inst, rand, y, minR, maxR) {
  // Plates stand in a loose crown on the back half, tallest at the back.
  for (let i = 0; i < 8; i++) {
    const a = Math.PI + (i / 7 - 0.5) * Math.PI * 1.1 + (rand() - 0.5) * 0.2;
    const r = Math.max(minR, maxR * 0.78) + rand() * 0.02;
    const w = 0.06 + rand() * 0.05;
    const h = 0.10 + rand() * 0.08 * (1 - Math.abs(i / 7 - 0.5));
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    inst.add('shard', PIECES.shard, [x, y + h / 2 - 0.012, z],
      [(rand() - 0.5) * 0.25 - 0.12, a + Math.PI, (rand() - 0.5) * 0.2, 'YXZ'], [w, h, 1],
      i % 3 === 0 ? 0xf6ead2 : 0x2d0f04);
    addBlob(inst, x, y, z, w * 1.3);
  }
  for (let i = 0; i < 10; i++) {
    const [x, z] = spot(rand, minR, maxR * 0.9);
    inst.add('chocolateBall', PIECES.chocolateBall, [x, y + 0.017, z], [0, 0, 0], 0.7 + rand() * 0.5);
    addBlob(inst, x, y, z, 0.05);
  }
}

const PETAL_COLORS = [0xf06d97, 0xffa36b, 0xb488e8, 0xfff1e6, 0xe84a7a];
// One piped flower: five creased petals round a few pearls.
function addPipedFlower(inst, rand, x, y, z, s, color) {
  const turn = rand() * TAU;
  for (let p = 0; p < 5; p++) {
    const a = turn + (p / 5) * TAU;
    inst.add('petal', PIECES.petal, [x, y + 0.004, z], [-0.28, a, 0, 'YXZ'], s, color);
  }
  for (let k = 0; k < 3; k++) {
    const a = turn + (k / 3) * TAU;
    inst.add('pearl', PIECES.pearl, [x + Math.sin(a) * 0.006 * s, y + 0.012 * s, z + Math.cos(a) * 0.006 * s], [0, 0, 0], s, 0xffe9a8);
  }
  addBlob(inst, x, y, z, 0.1 * s);
}

// A crescent of piped flowers with green piped leaves on one side.
function addFlowerCrescent(inst, rand, y, r, hasText, k = 1, turn = 0) {
  const n = 5;
  const from = (hasText ? Math.PI * 0.75 : Math.PI * 0.55) + turn;
  const span = hasText ? Math.PI * 0.5 : Math.PI * 0.9;
  for (let i = 0; i < n; i++) {
    const a = from + (i / (n - 1)) * span;
    const s = (i === 2 ? 1.9 : i % 2 ? 1.5 : 1.25) * k;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    addPipedFlower(inst, rand, x, y, z, s, PETAL_COLORS[i % PETAL_COLORS.length]);
    if (i < n - 1) {
      const la = a + span / (n - 1) / 2;
      inst.add('petal', PIECES.petal, [Math.sin(la) * (r + 0.03), y + 0.003, Math.cos(la) * (r + 0.03)], [-0.15, la, 0, 'YXZ'], [1.4 * k, 1.1 * k, 2.2 * k], 0x5f9e4a);
    }
  }
}

function addFiguresFlowers(inst, rand, ringR, y) {
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    addPipedFlower(inst, rand, Math.cos(a) * ringR, y, Math.sin(a) * ringR, 1.1, PETAL_COLORS[i]);
  }
}

const MAC_COLORS = [0xf28aa8, 0x9fd27f, 0xb99be8, 0xf9c86a, 0x86c4ea];
// Macarons standing on edge in a half ring at the back, two lying in front.
function addMacarons(inst, rand, y, minR, maxR, k = 1, turn = 0) {
  const r = Math.max(minR + 0.05, maxR * 0.7);
  const S = 1.45 * k;
  for (let i = 0; i < 5; i++) {
    const a = Math.PI + turn + (i / 4 - 0.5) * Math.PI * 0.9;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const rot = [Math.PI / 2 - 0.42, a + Math.PI, 0, 'YXZ'];
    const pos = [x, y + 0.03 * S, z];
    inst.add('macShell', PIECES.macShell, pos, rot, S, MAC_COLORS[i]);
    inst.add('macFill', PIECES.macFill, pos, rot, S, i % 2 ? 0xfff6e8 : 0x6b3a22);
    addBlob(inst, x, y, z, 0.09 * S);
  }
  for (let i = 0; i < 2; i++) {
    const a = (i - 0.5) * 0.9 + turn;
    const x = Math.sin(a) * r * 0.55, z = Math.cos(a) * r * 0.55;
    const pos = [x, y + 0.026 * S, z];
    inst.add('macShell', PIECES.macShell, pos, [0.12, rand() * TAU, 0.1], S, MAC_COLORS[(i + 2) % 5]);
    inst.add('macFill', PIECES.macFill, pos, [0.12, 0, 0.1], S, 0xfff6e8);
    addBlob(inst, x, y, z, 0.1 * S);
  }
}

const KISS_COLORS = [0xffffff, 0xfbe3ea, 0xffffff, 0xf3e6ff];
function addMeringues(inst, rand, y, minR, maxR, k = 1) {
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rand() * 0.2;
    const r = Math.max(minR, maxR * (i % 2 ? 0.78 : 0.55));
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const s = (0.032 + rand() * 0.012) * k;
    inst.add('kiss', PIECES.kiss, [x, y - 0.004, z], [(rand() - 0.5) * 0.15, rand() * TAU, (rand() - 0.5) * 0.15], [s, s, s], KISS_COLORS[i % 4]);
    addBlob(inst, x, y, z, s * 3);
  }
}

function addGold(inst, rand, ctx) {
  const { topY, minR, maxR, radius, isSquare } = ctx;
  for (let i = 0; i < 9; i++) {
    const [x, z] = spot(rand, Math.max(minR, maxR * 0.5), maxR);
    inst.add('goldLeaf', PIECES.goldLeaf, [x, topY + 0.006, z], [-Math.PI / 2 + (rand() - 0.5) * 0.5, rand() * TAU, 0, 'YXZ'], 0.018 + rand() * 0.02);
  }
  // A drift of gold leaf down one side of the cake.
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const y = topY * (0.92 - t * 0.7) + (rand() - 0.5) * 0.03;
    let x, z, ry;
    if (isSquare) { x = radius + 0.016; z = (t - 0.5) * radius * 0.7 + (rand() - 0.5) * 0.04; ry = Math.PI / 2; }
    else { const a = Math.PI * 0.35 + t * 0.5 + (rand() - 0.5) * 0.08; x = Math.sin(a) * (radius + 0.022); z = Math.cos(a) * (radius + 0.022); ry = a; }
    inst.add('goldLeaf', PIECES.goldLeaf, [x, y, z], [(rand() - 0.5) * 0.6, ry, rand() * TAU, 'YXZ'], 0.012 + rand() * 0.016 * (1 - t * 0.5));
  }
  for (let i = 0; i < 16; i++) {
    const [x, z] = spot(rand, minR, maxR);
    inst.add('dragee', PIECES.dragee, [x, topY + 0.007, z], [0, 0, 0], 0.8 + rand() * 0.5);
  }
  addGlitter(inst, rand, topY, minR, maxR + 0.02, 140, [0xf3c86b, 0xf3c86b, 0xfff1c9]);
}

/* ── Topper: a gold number (from the message) or a heart ─────────────── */
let font = null;
const getFont = () => (font ||= new Font(digitsFont));

function heartShape(s) {
  const h = new THREE.Shape();
  h.moveTo(0, -0.5 * s);
  h.bezierCurveTo(0.15 * s, -0.32 * s, 0.55 * s, -0.12 * s, 0.5 * s, 0.18 * s);
  h.bezierCurveTo(0.46 * s, 0.46 * s, 0.1 * s, 0.5 * s, 0, 0.26 * s);
  h.bezierCurveTo(-0.1 * s, 0.5 * s, -0.46 * s, 0.46 * s, -0.5 * s, 0.18 * s);
  h.bezierCurveTo(-0.55 * s, -0.12 * s, -0.15 * s, -0.32 * s, 0, -0.5 * s);
  return h;
}

export function buildTopper({ digits, topY, radius }) {
  const g = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xe9bf6a, metalness: 1, roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.1 });
  const H = Math.min(0.17, 0.09 + radius * 0.12);
  let geo;
  if (digits) {
    geo = new TextGeometry(digits, {
      font: getFont(), size: H, height: 0.014, curveSegments: 6,
      bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.0025, bevelSegments: 2,
    });
  } else {
    geo = new THREE.ExtrudeGeometry(heartShape(H * 1.1), { depth: 0.014, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 16 });
  }
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const w = bb.max.x - bb.min.x;
  const shape = new THREE.Mesh(geo, mat);
  const lift = 0.07;
  shape.position.y = topY + lift;
  shape.castShadow = true;
  g.add(shape);
  const stickGeo = new THREE.CylinderGeometry(0.0035, 0.0035, lift + 0.05, 8);
  for (const sx of [-w * 0.28, w * 0.28]) {
    const st = new THREE.Mesh(stickGeo, mat);
    st.position.set(sx, topY + lift / 2 - 0.02, 0);
    st.castShadow = true;
    g.add(st);
  }
  g.position.z = -radius * 0.42;
  return g;
}

/* ── Entry point ──────────────────────────────────────────────────────── */
// Adds the pieces of one decoration to `inst`. ctx: { topY, minR, maxR,
// radius, isSquare, hasText }. Returns an extra object to add (the topper),
// or null.
export function addDecoration(kind, inst, rand, ctx) {
  const { topY, minR, maxR, radius, hasText } = ctx;
  // Bigger cakes get slightly bigger pieces (a real 3 kg cake has the same
  // macarons, but they would read as crumbs on screen).
  const k = THREE.MathUtils.clamp(radius / 0.45, 1, 1.3);
  // Macarons and cream flowers both sit in an arc; the second one picked
  // goes to the other side of the cake instead of on top of the first.
  const arcTurn = () => { const t = (ctx.arcs || 0) * Math.PI; ctx.arcs = (ctx.arcs || 0) + 1; return t; };
  switch (kind) {
    case 'fruits':
      for (let i = 0; i < 6; i++) { const [x, z] = spot(rand, Math.max(minR, maxR * 0.25), maxR); addStrawberry(inst, rand, x, topY, z); }
      for (let i = 0; i < 3; i++) { const [x, z] = spot(rand, minR, maxR - 0.04); addOrangeSlice(inst, x, topY, z); }
      for (let i = 0; i < 2; i++) { const [x, z] = spot(rand, Math.max(minR, maxR * 0.3), maxR); addMint(inst, rand, x, topY + 0.02, z, 0.9); }
      return null;
    case 'berries':
      for (let i = 0; i < 18; i++) { const [x, z] = spot(rand, minR, maxR + 0.01); addBlueberry(inst, rand, x, topY, z); }
      for (let i = 0; i < 6; i++) { const [x, z] = spot(rand, minR, maxR); addRaspberry(inst, rand, x, topY, z); }
      for (let i = 0; i < 2; i++) { const [x, z] = spot(rand, Math.max(minR, 0.08), maxR); addStrawberry(inst, rand, x, topY, z); }
      { const [x, z] = spot(rand, Math.max(minR, maxR * 0.4), maxR); addMint(inst, rand, x, topY + 0.025, z); }
      return null;
    case 'chocolate_pieces':
      addChocolate(inst, rand, topY, minR, maxR);
      return null;
    case 'figures':
      addFiguresFlowers(inst, rand, hasText ? radius * 0.72 : (radius - 0.1) * 0.6, topY);
      addSprinkles(inst, rand, topY, minR, maxR + 0.02, 60);
      addGlitter(inst, rand, topY, minR, maxR, 60);
      return null;
    case 'macarons':
      addMacarons(inst, rand, topY, minR, maxR, k, arcTurn());
      return null;
    case 'meringue':
      addMeringues(inst, rand, topY, minR, maxR, k);
      return null;
    case 'mint':
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; const r = Math.max(minR, maxR * 0.7); addMint(inst, rand, Math.sin(a) * r, topY + 0.004, Math.cos(a) * r, 1.4 * k); }
      return null;
    case 'cream_flowers':
      addFlowerCrescent(inst, rand, topY, Math.max(minR + 0.04, maxR * 0.66), hasText, k, arcTurn());
      return null;
    case 'gold':
      addGold(inst, rand, ctx);
      return null;
    case 'topper':
      return buildTopper(ctx);
    default:
      addSprinkles(inst, rand, topY, minR, maxR + 0.02, 80);
      return null;
  }
}
