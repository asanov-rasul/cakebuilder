// The photo studio around the cake: the reflections (a studio built from
// softboxes, no image download), the backdrop, the table and a few props
// behind the cake. Everything is procedural.
import * as THREE from 'three';
import { canvasTexture, seededRandom, creamMat } from './cakeMaterials';
import { swirlGeometry } from './cakeDecor';

/* ── Reflections ──────────────────────────────────────────────────────── */
// A dim warm room with a big overhead softbox, a key box front-right, two
// strip lights behind (rim highlights on glaze and gold) and a soft fill.
// Rendered once into a pre-filtered environment map.
export function createStudioEnvironment(renderer) {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(24, 14, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x8c8178).multiplyScalar(0.35), side: THREE.BackSide }),
  );
  room.position.y = 5;
  scene.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6d5444).multiplyScalar(0.3) }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.9;
  scene.add(floor);
  const box = (w, h, color, intensity, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0.5, 0);
    scene.add(m);
  };
  box(7, 7, 0xfff6ea, 3.2, [0, 9, 0]);           // overhead
  box(3.5, 4.5, 0xffe9d0, 9, [5.5, 3.2, 5]);      // key, front right
  box(0.9, 6, 0xeef3ff, 8, [-6.5, 3, -4]);        // strip, back left
  box(0.9, 6, 0xfff0e2, 5, [6.5, 3, -5]);         // strip, back right
  box(4, 3, 0xffe2cc, 1.4, [-5.5, 1.2, 5.5]);     // fill card, front left
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return tex;
}

/* ── Surfaces ─────────────────────────────────────────────────────────── */
// White Carrara-like marble: cloudy base and soft grey veins.
const marbleMap = () => canvasTexture('marble', 1024, (ctx, S) => {
  const rand = seededRandom('marble');
  ctx.fillStyle = '#f1ebe4'; ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    const g = ctx.createRadialGradient(rand() * S, rand() * S, 0, rand() * S, rand() * S, S * (0.1 + rand() * 0.3));
    const v = (225 + rand() * 25) | 0;
    g.addColorStop(0, `rgba(${v},${v - 4},${v - 10},0.35)`); g.addColorStop(1, 'rgba(240,235,228,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  }
  const vein = (width, alpha) => {
    let x = rand() * S, y = -20;
    const dx = (rand() - 0.5) * 3;
    ctx.beginPath(); ctx.moveTo(x, y);
    while (y < S + 20) {
      x += dx * 8 + (rand() - 0.5) * 26; y += 10 + rand() * 18;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(120,112,108,${alpha})`; ctx.lineWidth = width; ctx.stroke();
  };
  ctx.lineJoin = 'round';
  if ('filter' in ctx) ctx.filter = 'blur(1.5px)';
  for (let i = 0; i < 7; i++) vein(0.6 + rand() * 1.6, 0.25 + rand() * 0.3);
  if ('filter' in ctx) ctx.filter = 'blur(5px)';
  for (let i = 0; i < 5; i++) vein(4 + rand() * 6, 0.08);
  if ('filter' in ctx) ctx.filter = 'none';
}, { srgb: true });

// Dark walnut boards with fine grain.
const walnutMap = () => canvasTexture('walnut', 1024, (ctx, S) => {
  const rand = seededRandom('walnut');
  const boards = 6, bw = S / boards;
  for (let b = 0; b < boards; b++) {
    const base = [58 + rand() * 14, 36 + rand() * 8, 24 + rand() * 6];
    ctx.fillStyle = `rgb(${base[0] | 0},${base[1] | 0},${base[2] | 0})`;
    ctx.fillRect(b * bw, 0, bw, S);
    for (let i = 0; i < 70; i++) {
      const x = b * bw + rand() * bw, k = rand() * 0.25;
      ctx.strokeStyle = `rgba(${rand() < 0.5 ? '20,10,6' : '110,72,46'},${0.12 + k})`;
      ctx.lineWidth = 0.5 + rand() * 1.8;
      ctx.beginPath(); ctx.moveTo(x, 0);
      for (let y = 0; y <= S; y += 32) ctx.lineTo(x + Math.sin(y * 0.012 + i) * (2 + rand() * 3), y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(10,5,3,0.65)'; ctx.fillRect(b * bw, 0, 2, S); // seam
  }
}, { srgb: true });

// Vertical gradient for the backdrop, with a soft glow behind the cake.
function backdropMaterial(top, bottom, glow) {
  const geo = new THREE.SphereGeometry(14, 48, 24);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(top), cBottom = new THREE.Color(bottom), cGlow = new THREE.Color(glow), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const t = THREE.MathUtils.smoothstep(y / 14, -0.1, 0.6);
    c.copy(cBottom).lerp(cTop, t);
    // Glow behind the cake (the camera looks towards -z).
    const behind = Math.max(0, -z / 14) * Math.exp(-((y / 14 - 0.08) ** 2) / 0.05) * Math.exp(-((x / 14) ** 2) / 0.12);
    c.lerp(cGlow, behind * 0.85);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  mesh.name = 'backdrop';
  mesh.renderOrder = -1;
  return mesh;
}

const THEMES = {
  light: { top: 0xe9ddd2, bottom: 0xd6c3b2, glow: 0xfff3e6, table: 'marble' },
  dark: { top: 0x140e0b, bottom: 0x2a1c15, glow: 0x4a3226, table: 'walnut' },
};

/* ── Props ────────────────────────────────────────────────────────────── */
function silver(rough = 0.2) { return new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 1, roughness: rough }); }

function cakeServer() {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(0.2, -0.045); s.quadraticCurveTo(0.23, 0, 0.2, 0.045); s.lineTo(0, 0);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: false }), silver(0.18));
  blade.rotation.x = -Math.PI / 2;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.06, 10), silver());
  neck.rotation.z = Math.PI / 2; neck.position.set(-0.03, 0.006, 0);
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.15, 4, 12), new THREE.MeshPhysicalMaterial({ color: 0xf4efe6, roughness: 0.3, clearcoat: 1 }));
  handle.rotation.z = Math.PI / 2; handle.position.set(-0.14, 0.013, 0);
  g.add(blade, neck, handle);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function plateStack() {
  const g = new THREE.Group();
  const prof = [[0, 0], [0.12, 0], [0.16, 0.012], [0.2, 0.02], [0.205, 0.016], [0.16, 0.006], [0.12, -0.004], [0, -0.004]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(prof, 64);
  const ceramic = new THREE.MeshPhysicalMaterial({ color: 0xfbf7f1, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1, side: THREE.DoubleSide });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a85a, metalness: 1, roughness: 0.25 });
  for (let i = 0; i < 2; i++) {
    const p = new THREE.Mesh(geo, ceramic);
    p.position.y = 0.004 + i * 0.022;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.203, 0.003, 6, 64), gold);
    rim.rotation.x = Math.PI / 2; rim.position.y = p.position.y + 0.018;
    g.add(p, rim);
  }
  // A folded linen napkin under the plates.
  const napkin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.008, 0.3, 1, 1, 1), new THREE.MeshPhysicalMaterial({ color: 0xe8b9b0, roughness: 0.9, sheen: 1, sheenColor: 0xffffff, sheenRoughness: 0.8 }));
  napkin.position.set(0.04, 0, 0.02); napkin.rotation.y = 0.5;
  g.add(napkin);
  // A dessert fork on the top plate.
  const fork = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.004, 0.012), silver());
  fork.position.set(0, 0.034, 0.03); fork.rotation.y = 0.8;
  g.add(fork);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function budVase() {
  const g = new THREE.Group();
  const prof = [[0, 0], [0.05, 0], [0.065, 0.04], [0.06, 0.1], [0.03, 0.17], [0.022, 0.21], [0.03, 0.225], [0.026, 0.228], [0.018, 0.21], [0, 0.2]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const vase = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), new THREE.MeshPhysicalMaterial({ color: 0xc7a89a, roughness: 0.35, clearcoat: 0.8 }));
  g.add(vase);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.6 });
  const bloomGeo = swirlGeometry({ ridges: 11, twist: 14, height: 0.9, depth: 0.32, taper: 0.25 });
  const blooms = [[0, 0.42, 0, 0.075, 0xf4a7b9], [0.07, 0.36, 0.03, 0.055, 0xfbd3dc], [-0.06, 0.33, -0.02, 0.05, 0xffffff]];
  for (const [x, y, z, s, col] of blooms) {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, y - 0.2, 6), stemMat);
    stem.position.set(x / 2, 0.2 + (y - 0.2) / 2, z / 2);
    stem.rotation.z = -Math.atan2(x, y - 0.2) * 0.9; stem.rotation.x = Math.atan2(z, y - 0.2) * 0.9;
    const bloom = new THREE.Mesh(bloomGeo, creamMat(col, { roughness: 0.55 }));
    bloom.position.set(x, y - s * 0.3, z); bloom.scale.setScalar(s);
    g.add(stem, bloom);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/* ── The set ──────────────────────────────────────────────────────────── */
// floorY: the table height (bottom of the cake stand).
export function buildStudioSet(theme, floorY) {
  const t = THEMES[theme] || THEMES.light;
  const set = new THREE.Group();
  set.name = 'studio-set';
  set.add(backdropMaterial(t.top, t.bottom, t.glow));

  const map = t.table === 'marble' ? marbleMap() : walnutMap();
  const table = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.4, 0.08, 120),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff, map, roughness: t.table === 'marble' ? 0.22 : 0.38,
      clearcoat: t.table === 'marble' ? 0.9 : 0.6, clearcoatRoughness: 0.12,
    }),
  );
  if (map) map.repeat.set(1, 1);
  table.position.y = floorY - 0.04;
  table.receiveShadow = true;
  set.add(table);

  // Props behind and beside the cake, a little out of focus.
  const server = cakeServer();
  server.position.set(-1.05, floorY + 0.002, -0.55); server.rotation.y = 2.4;
  const plates = plateStack();
  plates.position.set(1.25, floorY, -0.95); plates.rotation.y = 0.4;
  const vase = budVase();
  vase.position.set(-0.75, floorY, -1.55);
  vase.scale.setScalar(1.6);
  set.add(server, plates, vase);
  return set;
}

export function currentTheme() {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}
