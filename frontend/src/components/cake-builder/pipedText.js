// The message on top, piped in relief like a pastry chef writes with a
// bag: the text is drawn on a canvas, blurred into a rounded height map, and
// a fine grid is raised by it, so the letters catch the light and cast soft
// highlights. Any script works (Cyrillic included), no font files needed.
import * as THREE from 'three';
import { creamMat, glazeMat, luminance } from './cakeMaterials';

const S = 512;   // canvas size (px)
const GRID = 180; // grid cells per side

// Greedy word wrap; a word longer than the line is split by characters
// (lines.split tells, so the caller can try a smaller font first).
function wrapText(ctx, text, maxW) {
  const lines = [];
  let line = '';
  lines.split = false;
  const push = (word) => {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxW) { line = next; return; }
    if (line) lines.push(line);
    line = '';
    if (ctx.measureText(word).width <= maxW) { line = word; return; }
    lines.split = true;
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ''; }
      line += ch;
    }
  };
  text.trim().split(/\s+/).forEach(push);
  if (line) lines.push(line);
  return lines;
}

// Text as white strokes on black, largest font (up to 3 lines) that fits
// the circle in the middle of the cake. Returns the canvas and stroke width.
function drawMask(text) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const maxW = S * 0.80;
  let fs = 92, lines;
  for (; fs >= 30; fs -= 4) {
    ctx.font = `italic 700 ${fs}px Georgia, 'Times New Roman', serif`;
    lines = wrapText(ctx, text, maxW);
    if (!lines.split && lines.length <= 3 && lines.length * fs * 1.15 <= S * 0.62) break;
  }
  fs = Math.max(fs, 30);
  ctx.font = `italic 700 ${fs}px Georgia, 'Times New Roman', serif`;
  lines = wrapText(ctx, text, maxW).slice(0, 4);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const stroke = Math.max(2, fs * 0.07);
  ctx.lineWidth = stroke;
  const lh = fs * 1.15;
  const y0 = S / 2 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => { ctx.fillText(l, S / 2, y0 + i * lh); ctx.strokeText(l, S / 2, y0 + i * lh); });
  return { canvas: c, ctx, radius: Math.max(2, Math.round(fs * 0.05)) };
}

// Two passes of a separable box blur on a Float32Array (≈ a Gaussian).
function blur(src, r) {
  const tmp = new Float32Array(src.length);
  const pass = (from, to, horizontal) => {
    const w = 2 * r + 1;
    for (let line = 0; line < S; line++) {
      let acc = 0;
      const at = (k) => (horizontal ? line * S + k : k * S + line);
      for (let k = -r; k <= r; k++) acc += from[at(Math.min(S - 1, Math.max(0, k)))];
      for (let k = 0; k < S; k++) {
        to[at(k)] = acc / w;
        acc += from[at(Math.min(S - 1, k + r + 1))] - from[at(Math.max(0, k - r))];
      }
    }
  };
  for (let i = 0; i < 2; i++) { pass(src, tmp, true); pass(tmp, src, false); }
  return src;
}

export function buildPipedText(text, { size, creamColor }) {
  const { canvas, ctx, radius } = drawMask(text);
  const img = ctx.getImageData(0, 0, S, S).data;
  const h = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) h[i] = img[i * 4] / 255;
  blur(h, radius);

  // Alpha mask: the blurred strokes cut at half height (rounded ends).
  const out = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = Math.min(255, Math.max(0, (h[i] - 0.28) * 600));
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v;
    out.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  const alpha = new THREE.CanvasTexture(canvas);

  // Raised grid: height follows a round tube profile.
  const geo = new THREE.PlaneGeometry(size, size, GRID, GRID);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const H = size * 0.022;
  for (let i = 0; i < pos.count; i++) {
    const px = Math.min(S - 1, Math.round(uv.getX(i) * (S - 1)));
    const py = Math.min(S - 1, Math.round((1 - uv.getY(i)) * (S - 1)));
    const v = Math.max(0, h[py * S + px] - 0.2) / 0.8;
    pos.setZ(i, Math.sqrt(Math.min(1, v)) * H);
  }
  geo.computeVertexNormals();
  geo.rotateX(-Math.PI / 2);

  // Chocolate writing on a light cream, white cream writing on a dark one.
  const lightCream = luminance(creamColor) > 140;
  const material = lightCream
    ? glazeMat(0x4a1a0a, { alphaMap: alpha, alphaTest: 0.5, roughness: 0.25 })
    : creamMat(0xfff4e6, { alphaMap: alpha, alphaTest: 0.5, roughness: 0.5 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

// Puts the message on the cake (replacing any previous one). Hidden on a
// cut cake, where the gap would split it.
export function setCakeText(model, text) {
  const old = model.group.getObjectByName('cake-text');
  if (old) {
    model.group.remove(old);
    old.geometry.dispose();
    old.material.alphaMap?.dispose();
    old.material.dispose();
  }
  if (!text || !text.trim() || model.cut || typeof document === 'undefined') return;
  const size = model.radius * (model.isSquare ? 1.5 : 1.3);
  const mesh = buildPipedText(text, { size, creamColor: model.creamTop });
  mesh.name = 'cake-text';
  mesh.position.y = model.topY + 0.003;
  model.group.add(mesh);
}
