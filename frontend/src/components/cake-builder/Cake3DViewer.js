import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { shallow } from 'zustand/shallow';
import useCakeStore from '../../store/cakeStore';
import { useLang } from '../../i18n';
import Icon from '../Icon';
import { buildCakeModel, setCakeText, disposeObject } from './cakeScene';
import styles from './Cake3DViewer.module.css';

const FOV = 38;
const ELEV_DEFAULT = THREE.MathUtils.degToRad(30);
const ELEV_MIN = THREE.MathUtils.degToRad(8);
const ELEV_MAX = THREE.MathUtils.degToRad(68);
const FILLING_STEP = 3;

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
// Lands with a small bounce, like a layer settling on the one below.
const easeOutBack = (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

// Distance at which the whole model (stand and candles included) fits the
// canvas, whatever its size and aspect ratio.
function fitCamera(camera, bounds) {
  const h = bounds.height - bounds.bottom;
  camera.userData.target = new THREE.Vector3(0, bounds.bottom + h * 0.5, 0);
  const sphere = Math.hypot(bounds.radius, h * 0.5);
  const vFov = THREE.MathUtils.degToRad(FOV) / 2;
  const hFov = Math.atan(Math.tan(vFov) * camera.aspect);
  camera.userData.dist = (sphere / Math.sin(Math.min(vFov, hFov))) * 1.02;
}

// Which parts drop in again after a change: everything when the cake itself
// changes, only the affected layer otherwise.
function rolesFor(prev, next) {
  if (!prev || prev.shape !== next.shape || prev.size !== next.size) return null; // all
  const roles = new Set();
  if (prev.filling !== next.filling) { roles.add('sponge'); roles.add('slice'); }
  if (prev.cream !== next.cream) ['cream', 'border', 'deco', 'candle', 'slice'].forEach((r) => roles.add(r));
  if (prev.decorations !== next.decorations) roles.add('deco');
  if (prev.cut !== next.cut) roles.add('slice');
  return roles;
}

export default function Cake3DViewer() {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const prevSel = useRef(null);
  const [contextLost, setContextLost] = useState(false);
  const [cutChoice, setCutChoice] = useState(null); // null = automatic
  const { t } = useLang();
  const B = t.builder;

  const { shape, size, filling, cream, decorations, hasText, step } = useCakeStore(
    (s) => ({
      shape: s.shape, size: s.size, filling: s.filling, cream: s.cream,
      decorations: s.decorations, hasText: s.cakeText.trim().length > 0, step: s.step,
    }),
    shallow,
  );
  const cakeText = useCakeStore((s) => s.cakeText);
  const isSquare = /square|квадр|inedördül/i.test(`${shape?.slug || ''} ${shape?.name || ''}`);
  // The slice comes out by itself while the filling is being chosen.
  const cut = !isSquare && (cutChoice ?? step === FILLING_STEP);
  const cutRef = useRef(cut);
  cutRef.current = cut;

  // Rebuild the model when the selections change.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const sel = { shape, size, filling, cream, decorations, cut };
    const old = view.model;
    view.model = buildCakeModel({ ...sel, hasText });
    if (old) {
      view.scene.remove(old.group, old.plate);
      disposeObject(old.group); disposeObject(old.plate);
    }
    view.scene.add(view.model.group, view.model.plate);
    setCakeText(view.model, useCakeStore.getState().cakeText);
    view.glow.intensity = view.model.flames.length ? 0.35 : 0;
    view.glow.position.y = view.model.topY + 0.2;
    fitCamera(view.camera, view.model.bounds);
    view.startAssembly(rolesFor(prevSel.current, sel));
    prevSel.current = sel;
  }, [shape, size, filling, cream, decorations, hasText, cut]);

  // Message on the cake, debounced while typing.
  useEffect(() => {
    const id = setTimeout(() => {
      const view = viewRef.current;
      if (view?.model) setCakeText(view.model, cakeText);
    }, 150);
    return () => clearTimeout(id);
  }, [cakeText]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // Each mount gets its own <canvas>: the cleanup destroys the WebGL
    // context, which can never be reused (StrictMode remounts once in
    // development). Without WebGL the constructor throws and the
    // ErrorBoundary shows a picture instead.
    const renderer = new THREE.WebGLRenderer({ antialias: !coarse, alpha: true, powerPreference: 'high-performance' });
    const canvas = renderer.domElement;
    canvas.className = styles.canvas;
    host.appendChild(canvas);
    const W = host.clientWidth || 400, H = host.clientHeight || 340;
    renderer.setSize(W, H, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.01, 100);

    // Studio reflections for the glaze, the gold rim and the cream sheen.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    pmrem.dispose();
    scene.environment = envTex;

    scene.add(new THREE.HemisphereLight(0xfff4e6, 0x5a3a2c, 0.35));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.1);
    key.position.set(1.5, 4.4, 2.4);
    key.castShadow = true;
    const shadowSize = coarse ? 1024 : 2048;
    key.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(key.shadow.camera, { near: 0.5, far: 10, left: -1.7, right: 1.7, top: 1.7, bottom: -1.7 });
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.012;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xdbe6ff, 1.1);
    rim.position.set(-2.4, 2.2, -2.8);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffdcc4, 0.4);
    fill.position.set(-2.6, 0.8, 2);
    scene.add(fill);
    // One warm light for all candles. It always exists (only its intensity
    // changes): a changing light count makes three.js recompile every shader.
    const glow = new THREE.PointLight(0xff9a40, 0, 1.2, 1.5);
    scene.add(glow);

    // Assembly: parts drop onto the stand one after another.
    let assembly = null;
    const startAssembly = (roles) => {
      if (reduceMotion) return;
      assembly = { start: performance.now(), roles };
    };
    const runAssembly = (now) => {
      if (!assembly) return;
      const { model: m } = viewRef.current;
      const animated = m.parts.filter((p) => !assembly.roles || assembly.roles.has(p.userData.role));
      if (!animated.length) { assembly = null; return; }
      const first = Math.min(...animated.map((p) => p.userData.order));
      let done = true;
      for (const p of animated) {
        const local = (now - assembly.start - (p.userData.order - first) * 110) / 520;
        if (local < 1) done = false;
        const k = local <= 0 ? 0 : easeOutBack(Math.min(1, local));
        p.visible = local > 0;
        p.position.y = p.userData.baseY + (1 - k) * 0.55;
      }
      if (done) assembly = null;
    };

    viewRef.current = { scene, camera, glow, model: null, startAssembly };

    const st = useCakeStore.getState();
    const model = buildCakeModel({
      shape: st.shape, size: st.size, filling: st.filling, cream: st.cream,
      decorations: st.decorations, hasText: st.cakeText.trim().length > 0, cut: cutRef.current,
    });
    prevSel.current = { shape: st.shape, size: st.size, filling: st.filling, cream: st.cream, decorations: st.decorations, cut: cutRef.current };
    viewRef.current.model = model;
    scene.add(model.group, model.plate);
    setCakeText(model, st.cakeText);
    glow.intensity = model.flames.length ? 0.35 : 0;
    glow.position.y = model.topY + 0.2;
    fitCamera(camera, model.bounds);
    startAssembly(null);

    // Rotation with inertia (a flick keeps it spinning), a slow idle spin,
    // mouse tilt, and a camera that flies in on first show.
    const IDLE_SPEED = reduceMotion ? 0 : 0.22;
    let dragging = false, pointerType = 'mouse', lastX = 0, lastY = 0, lastT = 0;
    let rot = -0.5, vel = IDLE_SPEED, idleSince = 0;
    let elev = ELEV_DEFAULT, elevTarget = ELEV_DEFAULT;
    const intro = reduceMotion ? 0 : performance.now();
    let time = 0, prev = performance.now(), visible = true, frame;
    const pos = new THREE.Vector3();

    const animate = (now = performance.now()) => {
      frame = requestAnimationFrame(animate);
      if (!visible) { prev = now; return; } // off-screen: skip the work
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      time += dt;
      if (!dragging) {
        const target = now - idleSince > 1500 ? IDLE_SPEED : 0;
        vel += (target - vel) * (1 - Math.exp(-dt * 2.2));
        rot += vel * dt;
        if (now - idleSince > 2500) elevTarget += (ELEV_DEFAULT - elevTarget) * (1 - Math.exp(-dt * 1.5));
      }
      elev += (elevTarget - elev) * (1 - Math.exp(-dt * 8));

      const { model: m } = viewRef.current;
      m.group.rotation.y = rot;
      m.plate.rotation.y = rot;
      runAssembly(now);

      for (const f of m.flames) {
        const s = 1 + Math.sin(time * 9 + f.position.x * 13) * 0.12;
        f.scale.set(s, 1 + Math.sin(time * 6.3 + f.position.z * 7) * 0.08, s);
      }
      if (m.flames[0]) {
        m.flames[0].material.emissiveIntensity = 1.1 + Math.sin(time * 11) * 0.2;
        glow.intensity = 0.35 + Math.sin(time * 13) * 0.05;
      }

      // Camera: orbit position from elevation and distance; flies in at start.
      const { target: tgt, dist } = camera.userData;
      const p = intro ? Math.min(1, (now - intro) / 1600) : 1;
      const e = easeOutCubic(p);
      const d = dist * (1 + (1 - e) * 0.9);
      const el = elev + (1 - e) * 0.5;
      const sway = (1 - e) * 0.9;
      pos.set(Math.sin(sway) * Math.cos(el), Math.sin(el), Math.cos(sway) * Math.cos(el)).multiplyScalar(d).add(tgt);
      camera.position.copy(pos);
      camera.lookAt(tgt);
      renderer.render(scene, camera);
    };
    animate();

    const onDown = (e) => {
      dragging = true; pointerType = e.pointerType;
      lastX = e.clientX; lastY = e.clientY; lastT = performance.now(); vel = 0;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e) => {
      if (!dragging) return;
      const now = performance.now();
      const dx = (e.clientX - lastX) * 0.009;
      rot += dx;
      vel = vel * 0.6 + (dx / Math.max(0.008, (now - lastT) / 1000)) * 0.4;
      // Mouse and pen also tilt; on touch, vertical swipes scroll the page.
      if (pointerType !== 'touch') {
        elevTarget = THREE.MathUtils.clamp(elevTarget + (e.clientY - lastY) * 0.006, ELEV_MIN, ELEV_MAX);
      }
      lastX = e.clientX; lastY = e.clientY; lastT = now;
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false; idleSince = performance.now();
      if (performance.now() - lastT > 80) vel = 0;
      vel = THREE.MathUtils.clamp(vel, -12, 12);
    };
    const onKey = (e) => {
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'ArrowRight') { vel = k === 'ArrowLeft' ? -3 : 3; }
      else if (k === 'ArrowUp' || k === 'ArrowDown') {
        elevTarget = THREE.MathUtils.clamp(elevTarget + (k === 'ArrowUp' ? 0.15 : -0.15), ELEV_MIN, ELEV_MAX);
      } else return;
      idleSince = performance.now(); e.preventDefault();
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    host.addEventListener('keydown', onKey);

    const ro = new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fitCamera(camera, viewRef.current.model.bounds);
    });
    ro.observe(host);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    io.observe(host);

    const onContextLost = () => setContextLost(true);
    canvas.addEventListener('webglcontextlost', onContextLost);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      host.removeEventListener('keydown', onKey);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      disposeObject(scene);
      envTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      viewRef.current = null;
      prevSel.current = null;
    };
  }, []);

  if (contextLost) throw new Error('WebGL context lost');

  return (
    <div className={styles.viewer} data-label={B.preview3d}>
      <div
        ref={hostRef}
        className={styles.canvasHost}
        role="img"
        aria-label={`${B.preview3d}. ${B.dragRotate}`}
        tabIndex={0}
      />
      {!isSquare && filling && (
        <button
          type="button"
          className={`${styles.cutBtn} ${cut ? styles.cutOn : ''}`}
          aria-pressed={cut}
          onClick={() => setCutChoice(!cut)}
        >
          <Icon name="slice" size={18} />
          <span>{B.cutView}</span>
        </button>
      )}
      <div className={styles.hint} aria-hidden="true">
        <Icon name="rotate" size={14} /> {B.dragRotate}
      </div>
    </div>
  );
}
