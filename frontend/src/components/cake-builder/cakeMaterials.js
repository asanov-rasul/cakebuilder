// Materials and procedural textures shared by the cake model, the
// decorations and the studio set. Textures are drawn on canvases (no image
// downloads), built once and shared: they carry userData.shared and are never
// disposed with a model.
import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const TEX_UNIT = 0.35; // world units covered by one texture repeat
export const hasDOM = typeof document !== 'undefined';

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

// Smooth pseudo-noise for small surface irregularities.
export const snoise = (x, y, s = 1) => Math.sin(x * s * 2.1 + 0.5) * Math.cos(y * s * 1.7 + 1.3) * 0.5;

/* ── Colour helpers ────────────────────────────────────────────────────── */
const clamp255 = (v) => Math.max(0, Math.min(255, v));
export function shade(color, amount) {
  const r = clamp255(((color >> 16) & 0xff) + amount);
  const g = clamp255(((color >> 8) & 0xff) + amount);
  const b = clamp255((color & 0xff) + amount);
  return (r << 16) | (g << 8) | b;
}
export const luminance = (c) => 0.299 * ((c >> 16) & 0xff) + 0.587 * ((c >> 8) & 0xff) + 0.114 * (c & 0xff);

/* ── Canvas textures ──────────────────────────────────────────────────── */
const texCache = {};
export function canvasTexture(key, size, draw, { srgb = false, repeat = true } = {}) {
  if (key in texCache) return texCache[key];
  texCache[key] = null;
  if (!hasDOM) return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.shared = true;
  texCache[key] = tex;
  return tex;
}

// Sponge crumb on the outside of a layer: fine, even pores.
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
export const crumbMap = () => canvasTexture('crumbMap', 256, drawCrumb, { srgb: true });
export const crumbBump = () => canvasTexture('crumbBump', 256, drawCrumb);

// A freshly cut face: open air pockets of every size, a few loose crumbs
// with a highlight, and a soft grain between them.
const drawCutCrumb = (ctx, S) => {
  const rand = seededRandom('cut-crumb');
  ctx.fillStyle = '#e9e9e9'; ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) { // grain
    const v = (205 + rand() * 50) | 0;
    ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    ctx.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  for (let i = 0; i < 1400; i++) { // pores: dark hollow, lit lower rim
    const x = rand() * S, y = rand() * S;
    const r = 0.8 + Math.pow(rand(), 2.4) * 7;
    const rx = r * (0.6 + rand() * 0.9), rot = rand() * Math.PI;
    const v = (40 + rand() * 70) | 0;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.beginPath(); ctx.ellipse(x, y, rx, r, rot, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.ellipse(x, y + 0.6, rx, r, rot, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
  }
};
export const cutCrumbMap = () => canvasTexture('cutCrumbMap', 512, drawCutCrumb, { srgb: true });
export const cutCrumbBump = () => canvasTexture('cutCrumbBump', 512, drawCutCrumb);

// Spatula strokes on the cream coat: soft horizontal streaks and a few
// sharper ridges where the spatula lifted.
export const streakBump = () => canvasTexture('streak', 256, (ctx, S) => {
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, S, S);
  const rand = seededRandom('streak');
  for (let i = 0; i < 90; i++) {
    const y = rand() * S, h = 2 + rand() * 10, v = (100 + rand() * 60) | 0;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(0, y, S, h);
  }
  for (let i = 0; i < 14; i++) {
    const y = rand() * S, x = rand() * S, w = S * (0.2 + rand() * 0.5);
    ctx.fillStyle = 'rgba(190,190,190,0.5)';
    ctx.fillRect(x, y, w, 1.2);
    ctx.fillRect(x - S, y, w, 1.2); // wraps around
  }
});

// Warm halo around a candle flame.
export const glowTexture = () => canvasTexture('glow', 128, (ctx, S) => {
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,220,150,1)');
  g.addColorStop(0.25, 'rgba(255,170,80,0.55)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
}, { srgb: true, repeat: false });

// Soft round shadow for contact shading. Used as an alphaMap, which reads
// the green channel: white = full shadow, black = none.
export const blobTexture = () => canvasTexture('blob', 128, (ctx, S) => {
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.45, '#8c8c8c');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
}, { repeat: false });

// Soft ring of shadow where the cake meets the stand (dark at r = 0.8,
// fading both ways), mapped onto a disc.
export const ringShadowTexture = () => canvasTexture('ringShadow', 256, (ctx, S) => {
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#000');
  g.addColorStop(0.72, '#000');
  g.addColorStop(0.8, '#fff');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
}, { repeat: false });

export function scaleUV(geo, sx, sy) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  return geo;
}

/* ── Materials ─────────────────────────────────────────────────────────── */
export const std = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, ...opts });

// Light that enters cream scatters and comes out a little further on, so
// the terminator is soft and warm instead of a hard grey edge. Done by
// "wrapping" the diffuse light past the shadow side, tinted warm. Only the
// direct lights are changed; the result is one extra shader variant.
const SSS_CHUNK = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  '\tfloat dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;',
  `\tfloat nlRaw = dot( geometryNormal, directLight.direction );
\tfloat dotNL = saturate( nlRaw );
\tvec3 irradiance = dotNL * directLight.color;
\tfloat wrapNL = saturate( ( nlRaw + sssWrap ) / ( 1.0 + sssWrap ) );
\treflectedLight.directDiffuse += ( wrapNL - dotNL ) * directLight.color * sssTint * BRDF_Lambert( material.diffuseColor );`,
);
const SSS_OK = SSS_CHUNK !== THREE.ShaderChunk.lights_physical_pars_fragment;

function withScattering(material, wrap = 0.55, tint = 0xffc8a0) {
  if (!SSS_OK) return material; // three.js changed the chunk: plain material
  const tintColor = new THREE.Color(tint);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sssWrap = { value: wrap };
    shader.uniforms.sssTint = { value: tintColor };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', `uniform float sssWrap;\nuniform vec3 sssTint;\n${SSS_CHUNK}`);
  };
  material.customProgramCacheKey = () => 'cream-sss';
  return material;
}

// Cream: velvety sheen at grazing angles and soft scattered light.
export const creamMat = (color, opts = {}) => withScattering(new THREE.MeshPhysicalMaterial({
  color, sheen: 0.45, sheenRoughness: 0.65, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.5), ...opts,
}));

// Glossy ganache / glaze: a clear mirror-like coat over the colour.
export const glazeMat = (color, opts = {}) => new THREE.MeshPhysicalMaterial({
  color, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06, ...opts,
});

export const spongeMat = (color, cutFace = false) => new THREE.MeshStandardMaterial({
  color, roughness: cutFace ? 0.95 : 0.92,
  map: cutFace ? cutCrumbMap() : crumbMap(),
  bumpMap: cutFace ? cutCrumbBump() : crumbBump(),
  bumpScale: cutFace ? 4 : 1.5,
  side: cutFace ? THREE.DoubleSide : THREE.FrontSide,
  // Cut faces sit on the cream face behind them: draw them in front.
  polygonOffset: cutFace, polygonOffsetFactor: cutFace ? -2 : 0, polygonOffsetUnits: cutFace ? -2 : 0,
});

// Multiplied soft shadow (contact shading), drawn on top of a surface.
export const contactShadowMat = (map, opacity = 0.35) => new THREE.MeshBasicMaterial({
  color: 0x000000, alphaMap: map, transparent: true, opacity, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
});
