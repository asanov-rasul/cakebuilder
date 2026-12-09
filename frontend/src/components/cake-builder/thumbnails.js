// Option pictures rendered by the same 3D engine as the preview, so every
// card shows exactly what the customer will get (custom colours included)
// instead of generic clip-art. One small offscreen renderer is shared;
// pictures are made one at a time between frames and cached for the visit.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildCakeModel, disposeObject } from './cakeScene';

const SIZE = 200;
const FOV = 30;
let ctx = null; // { renderer, scene, camera }
let failed = false;
const cache = new Map(); // key -> Promise<string>
const queue = [];
let busy = false;

function setup() {
  if (ctx || failed) return ctx;
  try {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    pmrem.dispose();
    scene.add(new THREE.HemisphereLight(0xfff4e6, 0x5a3a2c, 0.4));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(1.5, 4.4, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    Object.assign(key.shadow.camera, { near: 0.5, far: 10, left: -1.6, right: 1.6, top: 1.6, bottom: -1.6 });
    key.shadow.normalBias = 0.012;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xdbe6ff, 1.1);
    rim.position.set(-2.4, 2.2, -2.8);
    scene.add(rim);
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 50);
    renderer.domElement.addEventListener('webglcontextlost', () => { failed = true; ctx = null; });
    ctx = { renderer, scene, camera };
  } catch {
    failed = true;
  }
  return ctx;
}

// Neutral cake the option is shown on.
const BASE = {
  shape: { slug: 'round', name: 'round' },
  size: null,
  filling: { name: 'vanilla' },
  cream: { name: 'buttercream' },
  decorations: [],
};

function stateFor(kind, item) {
  switch (kind) {
    case 'shapes': return { ...BASE, shape: item };
    case 'sizes': return { ...BASE, size: item };
    case 'fillings': return { ...BASE, filling: item, cut: true };
    case 'creams': return { ...BASE, cream: item };
    case 'decorations': return { ...BASE, decorations: [item] };
    default: return BASE;
  }
}

// Camera on a sphere of `radius` around `target`.
function aim(camera, target, radius, elevDeg, yawDeg) {
  const el = THREE.MathUtils.degToRad(elevDeg), yaw = THREE.MathUtils.degToRad(yawDeg);
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(FOV) / 2);
  camera.position.set(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)).multiplyScalar(dist).add(target);
  camera.lookAt(target);
}

let sizeBounds = null;
function render(kind, item) {
  const c = setup();
  if (!c) throw new Error('no WebGL');
  const { renderer, scene, camera } = c;
  const model = buildCakeModel(stateFor(kind, item));
  const { group, plate, bounds } = model;
  scene.add(group, plate);

  if (kind === 'fillings' && model.slice) {
    // Only the slice, turned so its cut face looks at the camera.
    group.children.forEach((ch) => { ch.visible = ch === model.slice; });
    plate.visible = false;
    model.slice.position.set(0, 0, 0);
    // Cylinder angle θ maps to θ + rotation.y: put the face at -gap/2 square
    // to the camera, then turn it a little for a three-quarter view.
    const gap = Math.PI / 3.4;
    model.slice.rotation.y = Math.PI / 2 + gap / 2 - 0.45;
    const h = model.topY;
    aim(camera, new THREE.Vector3(model.radius * 0.42, h * 0.5, -model.radius * 0.12), Math.hypot(model.radius * 0.55, h * 0.6) * 0.95, 18, 0);
  } else if (kind === 'decorations') {
    // Close-up of the top.
    group.rotation.y = 0.6;
    aim(camera, new THREE.Vector3(0, model.topY + 0.03, model.radius * 0.25), model.radius * 0.6, 40, 0);
  } else {
    // Whole cake on its stand. Sizes share one framing so they compare.
    if (kind === 'sizes' && !sizeBounds) {
      const big = buildCakeModel({ ...BASE, size: { weight_kg: 4 } });
      sizeBounds = big.bounds;
      disposeObject(big.group); disposeObject(big.plate);
    }
    const b = kind === 'sizes' ? sizeBounds : bounds;
    const h = b.height - b.bottom;
    group.rotation.y = plate.rotation.y = -0.5;
    aim(camera, new THREE.Vector3(0, b.bottom + h * 0.5, 0), Math.hypot(b.radius, h * 0.5) * 0.74, 22, 0);
  }

  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(group, plate);
  disposeObject(group); disposeObject(plate);
  return url;
}

function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const job = queue.shift();
  // Between frames, so choosing an option never stutters.
  const run = () => {
    try { job.resolve(render(job.kind, job.item)); } catch (e) { job.reject(e); }
    busy = false;
    pump();
  };
  if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 300 });
  else setTimeout(run, 16);
}

export function getThumb(kind, item) {
  const key = `${kind}:${item.id}:${item.name || ''}:${item.slug || ''}:${item.color || ''}:${item.weight_kg || ''}`;
  if (!cache.has(key)) {
    cache.set(key, new Promise((resolve, reject) => {
      queue.push({ kind, item, resolve, reject });
      pump();
    }));
  }
  return cache.get(key);
}
