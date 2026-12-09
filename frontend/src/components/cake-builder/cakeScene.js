// three.js model of the cake: sponge layers, cream, piped borders, drips or
// garlands, decorations, candles and the stand. Kept apart from the React
// component (Cake3DViewer.js), which owns the renderer, the studio, the
// animation loop and input.
//
// Performance: every repeated small piece goes through an Instancer (one
// draw call per kind), and random placement uses a seeded generator, so
// changing the cream does not reshuffle the berries.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { presetKey } from './menuPresets';
import { Instancer } from './instancer';
import {
  TAU, TEX_UNIT, seededRandom, snoise, shade, std, creamMat, glazeMat, spongeMat,
  streakBump, glowTexture, scaleUV, contactShadowMat, ringShadowTexture, canvasTexture,
} from './cakeMaterials';
import { rosetteGeometry, shellGeometry, addDecoration, addBlob } from './cakeDecor';

export { seededRandom } from './cakeMaterials';
export { setCakeText } from './pipedText';

/* ── Colours (keyed by the standard menu items, in any language) ─────────── */
const FILLING_COLORS = {
  chocolate:  { base: 0x2e1006, mid: 0x5c2210, light: 0x9b5a30 },
  vanilla:    { base: 0xf0d878, mid: 0xf5e498, light: 0xfdf5cc },
  strawberry: { base: 0xc0182c, mid: 0xe03050, light: 0xff7090 },
  red_velvet: { base: 0x7a0000, mid: 0x9a0808, light: 0xc01818 },
  default:    { base: 0xb07840, mid: 0xd09a60, light: 0xe8c080 },
};
const CREAM_COLORS = {
  buttercream:     { top: 0xfbecd0, side: 0xf6e2bb, drip: 0xe0a24a },
  chocolate_cream: { top: 0x2a0e04, side: 0x3d1608, drip: 0x1a0803 },
  vanilla_cream:   { top: 0xfbf4dc, side: 0xf6ecc4, drip: 0xf2dc7c },
  default:         { top: 0xfbecd0, side: 0xf6e2bb, drip: 0xe0a24a },
};
// How each cream is finished: caramel or ganache drips, or piped garlands;
// and the border round the base.
const CREAM_STYLE = {
  buttercream:     { drips: true, swags: false, bottom: 'shell', glossyTop: false },
  chocolate_cream: { drips: true, swags: false, bottom: 'rope', glossyTop: true },
  vanilla_cream:   { drips: false, swags: true, bottom: 'shell', glossyTop: false },
  default:         { drips: true, swags: false, bottom: 'shell', glossyTop: false },
};

const hexToInt = (hex) => (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : null);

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

// Shared textures (built once, reused by every model) are not disposed.
export function disposeObject(root) {
  const free = (t) => { if (t && !t.userData?.shared) t.dispose(); };
  root.traverse((o) => {
    o.geometry?.dispose();
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
      if (!m) return;
      free(m.map); free(m.bumpMap); free(m.roughnessMap); free(m.alphaMap);
      m.dispose();
    });
  });
}

/* ── Tubes of piped cream ─────────────────────────────────────────────── */
// A tube along `curve` whose cross-section is scaled by mod(u, v) (u along
// the tube 0..1, v round it 0..2π): ropes, beads, ruffles. `flatten`
// squashes it vertically.
function pipedTube(curve, { segments, radius, radial = 10, closed = false, mod = null, flatten = 1 }) {
  const g = new THREE.TubeGeometry(curve, segments, radius, radial, closed);
  const p = g.attributes.position;
  const c = new THREE.Vector3(), v3 = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(Math.min(u, 1), c);
    for (let k = 0; k <= radial; k++) {
      const idx = i * (radial + 1) + k;
      if (idx >= p.count) break;
      v3.fromBufferAttribute(p, idx).sub(c);
      v3.multiplyScalar(mod ? mod(u, (k / radial) * TAU) : 1);
      v3.y *= flatten;
      p.setXYZ(idx, c.x + v3.x, c.y + v3.y, c.z + v3.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

// Points round the cake at radius r, height y, from angle a0 over al
// (cylinder angles: x = sin a, z = cos a).
class ArcCurve extends THREE.Curve {
  constructor(r, y, a0, al) { super(); Object.assign(this, { r, y, a0, al }); }
  getPoint(t, out = new THREE.Vector3()) {
    const a = this.a0 + t * this.al;
    return out.set(Math.sin(a) * this.r, this.y, Math.cos(a) * this.r);
  }
}

// Strip texture for contact shading along a straight edge (an alphaMap:
// white = shadow, in the middle of the strip).
const stripShadowTexture = () => canvasTexture('stripShadow', 64, (ctx, S) => {
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#000'); g.addColorStop(0.5, '#fff'); g.addColorStop(1, '#000');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
}, { repeat: false });

/* ── Cake stand ───────────────────────────────────────────────────────── */
export const STAND_H = 0.3;
function buildStand(pr) {
  const stand = new THREE.Group();
  const ceramic = new THREE.MeshPhysicalMaterial({
    color: 0xfbf7f1, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide,
  });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a85a, metalness: 1, roughness: 0.2 });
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
  // Invisible floor that only shows the soft shadow (the live preview hides
  // it: there the table catches the shadow).
  const floor = new THREE.Mesh(new THREE.CircleGeometry(pr * 3, 48), new THREE.ShadowMaterial({ opacity: 0.18 }));
  floor.name = 'shadow-floor';
  floor.rotation.x = -Math.PI / 2; floor.position.y = -H; floor.receiveShadow = true;
  stand.add(body, rim, ring, foot, floor);
  return stand;
}

const creamTopMaterial = (style, cC) => (style.glossyTop
  ? creamMat(cC.top, { roughness: 0.24, clearcoat: 0.9, clearcoatRoughness: 0.12 })
  : creamMat(cC.top, { roughness: 0.42, clearcoat: 0.2, clearcoatRoughness: 0.45 }));

/* ── Round body (optionally a wedge) ──────────────────────────────────── */
// Builds sponge layers, filling and cream from angle t0 over tl radians
// (CylinderGeometry angles: x = sin θ, z = cos θ). A partial body gets cut
// faces that show the layers inside.
function roundBody(target, o, t0, tl, tag) {
  const { radius: R, layerH, layers, gapH, totalH, fC, cC, cream, style } = o;
  const full = tl >= TAU - 1e-6;
  const seg = Math.max(8, Math.round(72 * tl / TAU));
  const spongeMats = [spongeMat(fC.mid), spongeMat(fC.base)];
  const fillMat = creamMat(fC.light, { roughness: 0.45 });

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
      // The filling squeezes out a little between the layers.
      const fg = new THREE.CylinderGeometry(R * 1.006, R * 1.006, gapH, seg, 2, false, t0, tl);
      const fp = fg.attributes.position;
      for (let v = 0; v < fp.count; v++) {
        const vx = fp.getX(v), vz = fp.getZ(v), r = Math.hypot(vx, vz);
        if (r < 1e-6) continue;
        const mid = 1 - (Math.abs(fp.getY(v)) / (gapH / 2)) * 0.6;
        const bulge = (0.004 + snoise(Math.atan2(vz, vx) * 4, i * 3, 2) * 0.006) * mid;
        fp.setX(v, (vx / r) * (r + bulge)); fp.setZ(v, (vz / r) * (r + bulge));
      }
      fg.computeVertexNormals();
      fg.translate(0, gapH / 2, 0);
      const fm = new THREE.Mesh(fg, fillMat);
      fm.position.y = sponge.position.y + layerH;
      tag(fm, 'sponge', i + 0.5);
      target.add(fm);
    }
  }

  if (cream) {
    const creamSide = creamMat(cC.side, { roughness: 0.55, bumpMap: streakBump(), bumpScale: 1.4 });
    const creamTopMat = creamTopMaterial(style, cC);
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

    // Hand-finished edge: the cream rises in a soft lip round the top.
    const lipGeo = pipedTube(new ArcCurve(R + 0.006, totalH + 0.013, t0, tl), {
      segments: Math.max(12, Math.round(160 * tl / TAU)), radius: 0.014, radial: 8, closed: full, flatten: 0.55,
      mod: (u) => 1 + snoise(u * 40 * (tl / TAU), 1.3, 1) * 0.25,
    });
    const lip = new THREE.Mesh(lipGeo, creamTopMat);
    lip.castShadow = true; lip.receiveShadow = true;
    tag(lip, 'cream', layers + 0.4);
    target.add(lip);
  }

  // Soft contact shadow on the stand round the base.
  const Rd = (R + 0.022) / 0.8;
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(Rd, seg + 8, t0 - Math.PI / 2, tl), contactShadowMat(ringShadowTexture(), 0.45));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.0015;
  target.add(shadow);

  if (full) return;

  // Cut faces at both ends of the wedge: crumb with open pores and a wavy
  // line of filling that bulges out a little at the edge.
  const cutSponge = [spongeMat(fC.mid, true), spongeMat(fC.base, true)];
  const cutFill = creamMat(fC.light, { roughness: 0.4, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const coatFace = cream ? creamMat(cC.side, { roughness: 0.5, side: THREE.DoubleSide }) : null;
  for (const [n, theta] of [[0, t0], [1, t0 + tl]]) {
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
        const y0 = i * (layerH + gapH) + layerH;
        const wave = (x, k) => Math.sin(x * 38 + k + n * 2 + i) * 0.0035 + Math.sin(x * 91 + k) * 0.0015;
        const s = new THREE.Shape();
        const steps = 24;
        s.moveTo(0, y0 + wave(0, 0) - 0.002);
        for (let k = 1; k <= steps; k++) { const x = (k / steps) * R; s.lineTo(x, y0 + wave(x, 0) - 0.002); }
        s.quadraticCurveTo(R + 0.012, y0 + gapH / 2, R, y0 + gapH + 0.002);
        for (let k = steps - 1; k >= 0; k--) { const x = (k / steps) * R; s.lineTo(x, y0 + gapH + wave(x, 3) + 0.002); }
        face.add(new THREE.Mesh(new THREE.ShapeGeometry(s, 4), cutFill));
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
  const { radius: R, layerH, layers, gapH, totalH, fC, cC, cream, style } = o;
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const edge = (v) => Math.abs(Math.abs(v) - R) < 1e-6;
  // Cut faces show open pores; the outside keeps the fine crumb.
  const spongeMats = cutMode ? [spongeMat(fC.mid, true), spongeMat(fC.base, true)] : [spongeMat(fC.mid), spongeMat(fC.base)];
  const fillMat = creamMat(fC.light, { roughness: 0.45 });
  for (let i = 0; i < layers; i++) {
    const geo = scaleUV(new THREE.BoxGeometry(w, layerH, d, 4, 2, 4), Math.max(w, d) / TEX_UNIT, layerH / TEX_UNIT);
    geo.translate(cx, layerH / 2, cz);
    const sponge = new THREE.Mesh(geo, spongeMats[i % 2]);
    sponge.position.y = i * (layerH + gapH);
    sponge.castShadow = true; sponge.receiveShadow = true;
    tag(sponge, 'sponge', i);
    target.add(sponge);
    if (i < layers - 1) {
      // Set back 2 % from the outline; at a cut it bulges out a little.
      const out = 0.004;
      const ix0 = edge(x0) ? x0 + R * 0.02 : x0 - out, ix1 = edge(x1) ? x1 - R * 0.02 : x1 + out;
      const iz0 = edge(z0) ? z0 + R * 0.02 : z0 - out, iz1 = edge(z1) ? z1 - R * 0.02 : z1 + out;
      const fg = new THREE.BoxGeometry(ix1 - ix0, gapH, iz1 - iz0, 6, 2, 6);
      const fp = fg.attributes.position;
      for (let v = 0; v < fp.count; v++) {
        if (Math.abs(fp.getY(v)) > 1e-6) continue; // round the middle line out
        fp.setX(v, fp.getX(v) * 1.006); fp.setZ(v, fp.getZ(v) * 1.006);
      }
      fg.computeVertexNormals();
      fg.translate((ix0 + ix1) / 2, gapH / 2, (iz0 + iz1) / 2);
      const fm = new THREE.Mesh(fg, fillMat);
      fm.position.y = sponge.position.y + layerH;
      tag(fm, 'sponge', i + 0.5);
      target.add(fm);
    }
  }

  // Contact shadow strips along the outline edges.
  const T = 0.014; // coat thickness
  const strip = (len, px, pz, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len + 0.06, 0.07), contactShadowMat(stripShadowTexture(), 0.42));
    m.rotation.set(-Math.PI / 2, ry, 0, 'YXZ');
    m.position.set(px, 0.0015, pz);
    target.add(m);
  };
  const off = (cream ? T : 0) + 0.006;
  if (edge(z1)) strip(w, cx, z1 + off, 0);
  if (edge(z0)) strip(w, cx, z0 - off, 0);
  if (edge(x1)) strip(d, x1 + off, cz, Math.PI / 2);
  if (edge(x0)) strip(d, x0 - off, cz, Math.PI / 2);

  if (!cream) return;

  const coat = new THREE.Group();
  const sideMat = creamMat(cC.side, { roughness: 0.55, bumpMap: streakBump(), bumpScale: 1.4 });
  const topMat = creamTopMaterial(style, cC);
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
    pm.position.set(px, H / 2, pz); pm.rotation.y = ry; pm.castShadow = true; pm.receiveShadow = true;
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

  // Lip along the outline edges of the top.
  const lips = [];
  const y = totalH + 0.016, e = T * 0.5;
  const lipAlong = (a, b) => lips.push(pipedTube(new THREE.LineCurve3(a, b), {
    segments: 24, radius: 0.013, radial: 8, flatten: 0.55,
    mod: (u) => 1 + snoise(u * 9 + a.x * 7, a.z * 5, 1) * 0.25,
  }));
  if (edge(z1)) lipAlong(new THREE.Vector3(sx0, y, z1 + e), new THREE.Vector3(sx1, y, z1 + e));
  if (edge(z0)) lipAlong(new THREE.Vector3(sx0, y, z0 - e), new THREE.Vector3(sx1, y, z0 - e));
  if (edge(x1)) lipAlong(new THREE.Vector3(x1 + e, y, sz0), new THREE.Vector3(x1 + e, y, sz1));
  if (edge(x0)) lipAlong(new THREE.Vector3(x0 - e, y, sz0), new THREE.Vector3(x0 - e, y, sz1));
  if (lips.length) {
    const lip = new THREE.Mesh(mergeGeometries(lips), topMat);
    lips.forEach((g) => g.dispose());
    lip.castShadow = true;
    coat.add(lip);
  }
  tag(coat, 'cream', layers + 0.3);
  target.add(coat);
}

/* ── Piped garlands (instead of drips on the vanilla cream) ──────────── */
function buildSwags(o, inGap) {
  const { radius: R, totalH, isSquare } = o;
  const geos = [];
  const add = (pts) => {
    geos.push(pipedTube(new THREE.CatmullRomCurve3(pts), {
      segments: 60, radius: 0.0085, radial: 8,
      mod: (u, v) => 1 + 0.3 * Math.max(0, Math.sin(u * TAU * 7)) + 0.08 * Math.cos(v * 4 + u * 90),
    }));
  };
  const sag = 0.045 + Math.min(0.03, totalH * 0.06);
  const top = totalH - 0.03;
  if (!isSquare) {
    const n = Math.max(7, Math.round((TAU * R) / 0.26));
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, al = TAU / n, mid = a0 + al / 2;
      if (inGap(Math.sin(mid) * R, Math.cos(mid) * R)) continue;
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8, a = a0 + t * al, r = R + 0.03 + Math.sin(Math.PI * t) * 0.004;
        pts.push(new THREE.Vector3(Math.sin(a) * r, top - sag * Math.sin(Math.PI * t), Math.cos(a) * r));
      }
      add(pts);
    }
  } else {
    const e = R + 0.03, per = 2;
    for (let side = 0; side < 4; side++) {
      for (let j = 0; j < per; j++) {
        const u0 = -R + (2 * R * j) / per, ul = (2 * R) / per, um = u0 + ul / 2;
        const [mx, mz] = [[um, e], [e, -um], [-um, -e], [-e, um]][side];
        if (inGap(mx, mz)) continue;
        const pts = [];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8, u = u0 + t * ul;
          const [x, z] = [[u, e], [e, -u], [-u, -e], [-e, u]][side];
          pts.push(new THREE.Vector3(x, top - sag * Math.sin(Math.PI * t), z));
        }
        add(pts);
      }
    }
  }
  if (!geos.length) return null;
  const g = mergeGeometries(geos);
  geos.forEach((x) => x.dispose());
  return g;
}

// Rope border round the base of a round cake: three twisted strands.
function ropeGeometry(R, a0, al) {
  return pipedTube(new ArcCurve(R + 0.03, 0.014, a0, al), {
    segments: Math.max(24, Math.round(420 * al / TAU)), radius: 0.016, radial: 12, closed: al >= TAU - 1e-6,
    mod: (u, v) => 1 + 0.22 * Math.cos(v * 3 + u * al * (R + 0.03) * 260),
  });
}

/* ── The cake ──────────────────────────────────────────────────────────── */
// Builds the cake group (bottom at y = 0, standing on the stand) and the
// stand group. state: { shape, size, filling, cream, decorations, hasText,
// digits, cut }. `cut` takes out a slice (a wedge, or a rectangle on square
// cakes) and stands it in front; the pieces on top of it go with it. Every
// part carries userData.role / order for the assembly animation.
export function buildCakeModel(state) {
  const { shape, size, filling, cream, decorations = [], hasText, digits = '', cut = false } = state;
  const isSquare = isSquareShape(shape);
  const showCut = !!cut;
  const { radius, layerH, layers, gapH } = cakeDims(size?.weight_kg, isSquare);
  const fC = fillingPalette(filling);
  const cC = creamPalette(cream);
  const style = CREAM_STYLE[presetKey('creams', cream)] || CREAM_STYLE.default;
  const totalH = layers * layerH + (layers - 1) * gapH;
  const topY = cream ? totalH + 0.012 : totalH;
  const group = new THREE.Group();
  const parts = [];
  const tag = (obj, role, order) => { obj.userData.role = role; obj.userData.order = order; parts.push(obj); };

  const GAP = showCut && !isSquare ? Math.PI / 3.4 : 0;
  // Whether a top position (x, z) lies on the slice.
  const inGap = (x, z) => showCut && (isSquare
    ? Math.abs(x) < SQ_CUT * radius + 0.04 && z > SQ_DEPTH * radius - 0.04
    : Math.abs(Math.atan2(x, z)) < GAP / 2 + 0.05);
  const o = { radius, layerH, layers, gapH, totalH, fC, cC, cream, style, isSquare };

  /* Body. The slice is built in cake coordinates inside `sliceInner`, so
     the pieces that sit on it can be moved there unchanged. */
  let slice = null, sliceInner = null, sliceHome = null, sliceFinal = null, knife = null;
  if (isSquare) {
    const R = radius;
    if (!showCut) {
      squareBody(group, o, [-R, R], [-R, R], tag, false);
    } else {
      const hw = SQ_CUT * R, zc = SQ_DEPTH * R;
      squareBody(group, o, [-R, -hw], [-R, R], tag, true);
      squareBody(group, o, [hw, R], [-R, R], tag, true);
      squareBody(group, o, [-hw, hw], [-R, zc], tag, true);
      slice = new THREE.Group();
      sliceInner = new THREE.Group();
      squareBody(sliceInner, o, [-hw, hw], [zc, R], () => {}, true);
      const cz = (zc + R) / 2;
      sliceInner.position.z = -cz; // pivot at the piece's centre
      slice.add(sliceInner);
      sliceHome = { pos: new THREE.Vector3(0, 0, cz), ry: 0 };
      sliceFinal = { pos: new THREE.Vector3(0, 0, R * 1.42), ry: -0.3 };
      knife = {
        bladeLen: R * 1.1 + 0.1,
        strokes: [
          { x: -hw, z: zc - 0.01, ry: Math.PI / 2 },
          { x: hw, z: zc - 0.01, ry: Math.PI / 2 },
          { x: -hw - 0.01, z: zc, ry: Math.PI },
        ],
      };
    }
  } else {
    roundBody(group, o, GAP / 2, TAU - GAP, tag);
    if (showCut) {
      slice = new THREE.Group();
      sliceInner = slice;
      roundBody(slice, o, -GAP / 2, GAP, () => {});
      sliceHome = { pos: new THREE.Vector3(0, 0, 0), ry: 0 };
      sliceFinal = { pos: new THREE.Vector3(0, 0, 0.06 + radius * 0.22), ry: 0 };
      knife = {
        bladeLen: radius + 0.14,
        // Blade along the cut line, tip just past the centre.
        strokes: [GAP / 2, -GAP / 2].map((th) => ({ x: -0.03 * Math.sin(th), z: -0.03 * Math.cos(th), ry: th + Math.PI / 2 })),
      };
    }
  }
  if (slice) {
    slice.position.copy(sliceFinal.pos);
    slice.rotation.y = sliceFinal.ry;
    tag(slice, 'slice', layers + 2.6);
    group.add(slice);
  }

  // Builds an Instancer into a tagged group; pieces on the slice go with it.
  const place = (inst, role, order) => {
    if (sliceInner) {
      const onSlice = inst.split((it) => inGap(it.pos[0], it.pos[2]));
      if (onSlice.size) onSlice.build(sliceInner);
    }
    const g = inst.build(new THREE.Group());
    tag(g, role, order);
    group.add(g);
    return g;
  };

  /* Ganache / caramel drips: glossy, of different lengths, each with a drop. */
  if (cream && style.drips) {
    const drips = new Instancer();
    const dripPiece = () => {
      const g = new THREE.CylinderGeometry(0.014, 0.009, 1, 10, 1, true);
      g.translate(0, -0.5, 0); // hangs down from the rim
      return { geometry: g, material: glazeMat(cC.drip) };
    };
    const dropPiece = () => {
      const g = new THREE.SphereGeometry(0.0125, 14, 10);
      g.scale(1, 1.3, 1);
      return { geometry: g, material: glazeMat(cC.drip) };
    };
    const dr = seededRandom('drips');
    const n = isSquare ? 20 : 22;
    for (let d = 0; d < n; d++) {
      let x, z;
      if (isSquare) {
        const side = d % 4, k = Math.floor(d / 4), per = n / 4;
        const u = (((k + 0.5) / per) * 2 - 1) * radius * 0.9 + (dr() - 0.5) * 0.03, e = radius + 0.017;
        [x, z] = [[u, e], [e, -u], [-u, -e], [-e, u]][side];
      } else {
        const a = (d / n) * TAU + (dr() - 0.5) * 0.2;
        x = Math.sin(a) * (radius + 0.018); z = Math.cos(a) * (radius + 0.018);
      }
      const h = dr() < 0.3 ? 0.1 + dr() * 0.08 : 0.03 + dr() * 0.05;
      drips.add('drip', dripPiece, [x, totalH + 0.012, z], [0, 0, 0], [1, h, 1]);
      drips.add('drop', dropPiece, [x, totalH + 0.012 - h, z], [0, 0, 0], 0.9 + h * 2.4);
    }
    place(drips, 'cream', layers + 0.8);
  }

  /* Piped garlands for the vanilla cream. */
  if (cream && style.swags) {
    const geo = buildSwags(o, inGap);
    if (geo) {
      const swags = new THREE.Mesh(geo, creamMat(cC.top, { roughness: 0.5 }));
      swags.castShadow = true; swags.receiveShadow = true;
      tag(swags, 'border', layers + 1.0);
      group.add(swags);
    }
  }

  /* Piped borders: rosettes round the top; shells or a rope round the base. */
  if (cream) {
    const border = new Instancer();
    const br = seededRandom('border');
    const pipedMat = () => creamMat(cC.top, { roughness: 0.46, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    const rosette = () => ({ geometry: rosetteGeometry(), material: pipedMat() });
    const shell = () => ({ geometry: shellGeometry(), material: pipedMat() });
    // Positions round the outline at `inset` from the edge, `step` apart,
    // with the direction along the outline (as a y rotation).
    const around = (inset, step, fn) => {
      if (isSquare) {
        const e = radius - inset;
        const count = Math.max(4, Math.round((2 * e) / step));
        for (let side = 0; side < 4; side++) {
          for (let k = 0; k < count; k++) {
            const u = -e + (2 * e * k) / count;
            const [x, z] = [[u, e], [e, -u], [-u, -e], [-e, u]][side];
            fn(x, z, [Math.PI / 2, Math.PI, -Math.PI / 2, 0][side], k);
          }
        }
      } else {
        const rr = radius - inset;
        const count = Math.max(10, Math.round((TAU * rr) / step));
        for (let k = 0; k < count; k++) {
          const a = (k / count) * TAU;
          fn(Math.sin(a) * rr, Math.cos(a) * rr, a + Math.PI / 2, k);
        }
      }
    };
    // Top: rosettes, each a little different, like piped by hand.
    around(0.045, 0.092, (x, z, dir, k) => {
      const s = 0.058 * (0.9 + br() * 0.2);
      border.add('rosette', rosette, [x, topY - 0.012 + br() * 0.004, z],
        [(br() - 0.5) * 0.2, k * 0.7 + br(), (br() - 0.5) * 0.2], [s, s * (0.9 + br() * 0.2), s]);
      addBlob(border, x, topY - 0.004, z, s * 2.1);
    });
    if (style.bottom === 'shell' || isSquare) {
      around(-0.03, 0.05, (x, z, dir) => {
        const s = 0.03 * (0.93 + br() * 0.14);
        border.add('shell', shell, [x, 0, z], [0, dir, 0], [s, s * 1.05, s]);
      });
    }
    place(border, 'border', layers + 1.2);

    if (style.bottom === 'rope' && !isSquare) {
      const ropeMat = creamMat(cC.top, { roughness: 0.4, clearcoat: 0.5 });
      const rope = new THREE.Mesh(ropeGeometry(radius, GAP / 2, TAU - GAP), ropeMat);
      rope.castShadow = true; rope.receiveShadow = true;
      tag(rope, 'border', layers + 1.25);
      group.add(rope);
      if (sliceInner) {
        const piece = new THREE.Mesh(ropeGeometry(radius, -GAP / 2, GAP), ropeMat);
        piece.castShadow = true;
        sliceInner.add(piece);
      }
    }
  }

  /* Decorations. With a message on top they keep to an outer ring. */
  const maxR = radius - (cream ? 0.09 : 0.05);
  const minR = hasText && !showCut ? radius * 0.55 : 0;
  const ctx = { topY, minR, maxR, radius, isSquare, hasText, digits };
  let topperTop = 0;
  decorations.forEach((deco, di) => {
    const inst = new Instancer();
    const rand = seededRandom(`deco-${deco.id}-${deco.name}`);
    const extra = addDecoration(presetKey('decorations', deco), inst, rand, ctx);
    const g = place(inst, 'deco', layers + 1.8 + di * 0.35);
    if (extra) { g.add(extra); topperTop = topY + 0.26; }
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
    const flameMat = std(0xffe08a, { emissive: 0xff7a10, emissiveIntensity: 2.2, roughness: 0.1, transparent: true, opacity: 0.92 });
    const glow = glowTexture();
    const glowMat = glow ? new THREE.SpriteMaterial({ map: glow, color: 0xffb066, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }) : null;
    const candlePiece = () => ({ geometry: new THREE.CylinderGeometry(0.018, 0.018, 1, 16), material: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.35, clearcoat: 0.6 }) });
    const wickPiece = () => ({ geometry: new THREE.CylinderGeometry(0.003, 0.003, 0.020, 4), material: std(0x1a1008, { roughness: 0.9 }), shadow: false });
    for (let c = 0; c < count; c++) {
      const a = (c / count) * TAU + Math.PI / count;
      const x = Math.sin(a) * ringR, z = Math.cos(a) * ringR;
      if (inGap(x, z)) continue;
      const h = 0.12 + (c % 3) * 0.022;
      candles.add('candle', candlePiece, [x, topY + h / 2, z], [0, 0, 0], [1, h, 1], colors[c % 5]);
      candles.add('wick', wickPiece, [x, topY + h + 0.010, z]);
      addBlob(candles, x, topY, z, 0.06);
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
    group, plate, flames, parts, slice, sliceHome, sliceFinal, knife,
    radius, isSquare, topY, cut: showCut, creamTop: cream ? cC.top : fC.mid,
    // What the camera has to keep in view.
    bounds: { radius: pr + 0.02, height: Math.max(candleTop, topperTop), bottom: -STAND_H },
  };
}
