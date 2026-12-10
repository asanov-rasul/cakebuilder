import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { shallow } from 'zustand/shallow';
import useCakeStore from '../../store/cakeStore';
import { useLang } from '../../i18n';
import Icon from '../Icon';
import { buildCakeModel, setCakeText, disposeObject, STAND_H } from './cakeScene';
import { createStudioEnvironment, buildStudioSet, currentTheme } from './studio';
import { buildKnife, setKnifeOpacity } from './knife';
import { createPostFx } from './postFx';
import styles from './Cake3DViewer.module.css';

const FOV = 38;
const ELEV_DEFAULT = THREE.MathUtils.degToRad(30);
const ELEV_MIN = THREE.MathUtils.degToRad(8);
const ELEV_MAX = THREE.MathUtils.degToRad(68);
const ELEV_TOP = ELEV_MAX; // the "from above" button
const FILLING_STEP = 3;
const CUT_VIEW = -0.5; // cake turn that shows the cut to the camera

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// Lands with a small bounce, like a layer settling on the one below.
const easeOutBack = (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
// The number for a topper: the first one or two digits of the message.
const digitsOf = (text) => (text.match(/\d{1,2}/) || [''])[0];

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
// changes, only the affected layer otherwise. Cutting is animated by the
// knife instead.
function rolesFor(prev, next) {
  if (!prev || prev.shape !== next.shape || prev.size !== next.size) return null; // all
  const roles = new Set();
  if (prev.cut !== next.cut) return roles;
  if (prev.filling !== next.filling) { roles.add('sponge'); roles.add('slice'); }
  if (prev.cream !== next.cream) ['cream', 'border', 'deco', 'candle', 'slice'].forEach((r) => roles.add(r));
  if (prev.decorations !== next.decorations || prev.digits !== next.digits) roles.add('deco');
  return roles;
}

export default function Cake3DViewer() {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const prevSel = useRef(null);
  const [contextLost, setContextLost] = useState(false);
  const [cutChoice, setCutChoice] = useState(null); // null = automatic
  // Phones cannot tilt by dragging (vertical swipes scroll the page), so a
  // button switches between the usual angle and a look from above.
  const [topView, setTopView] = useState(false);
  const topRef = useRef(topView);
  topRef.current = topView;
  const { t } = useLang();
  const B = t.builder;

  const { shape, size, filling, cream, decorations, hasText, digits, step } = useCakeStore(
    (s) => ({
      shape: s.shape, size: s.size, filling: s.filling, cream: s.cream,
      decorations: s.decorations, hasText: s.cakeText.trim().length > 0, digits: digitsOf(s.cakeText), step: s.step,
    }),
    shallow,
  );
  const cakeText = useCakeStore((s) => s.cakeText);
  // The slice comes out by itself while the filling is being chosen.
  const cut = cutChoice ?? step === FILLING_STEP;
  const cutRef = useRef(cut);
  cutRef.current = cut;

  // Rebuild the model when the selections change.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const sel = { shape, size, filling, cream, decorations, digits, cut };
    view.setModel(buildCakeModel({ ...sel, hasText }), prevSel.current, sel);
    prevSel.current = sel;
  }, [shape, size, filling, cream, decorations, hasText, digits, cut]);

  // Message on the cake, debounced while typing.
  useEffect(() => {
    const id = setTimeout(() => {
      const view = viewRef.current;
      if (view?.model) setCakeText(view.model, cakeText);
    }, 150);
    return () => clearTimeout(id);
  }, [cakeText]);

  useEffect(() => { viewRef.current?.setTop(topView); }, [topView]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // Each mount gets its own <canvas>: the cleanup destroys the WebGL
    // context, which can never be reused (StrictMode remounts once in
    // development). Without WebGL the constructor throws and the
    // ErrorBoundary shows a picture instead.
    const renderer = new THREE.WebGLRenderer({ antialias: !coarse, powerPreference: 'high-performance' });
    const canvas = renderer.domElement;
    canvas.className = styles.canvas;
    host.appendChild(canvas);
    const W = host.clientWidth || 400, H = host.clientHeight || 340;
    // 1.5 looks the same as 2 on a retina screen with antialiasing, and draws
    // 44 % fewer pixels in every pass.
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setSize(W, H, false);
    renderer.setPixelRatio(pixelRatio);
    renderer.shadowMap.enabled = true;
    // Soft shadows with blurred edges; phones keep the cheaper filter.
    renderer.shadowMap.type = coarse ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.0;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.05, 60);

    // Studio reflections for the glaze, the gold and the cream sheen.
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;

    scene.add(new THREE.HemisphereLight(0xfff4e6, 0x5a3a2c, 0.3));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.2);
    key.position.set(1.6, 4.4, 2.4);
    key.castShadow = true;
    // The shadow is redrawn every frame (the cake turns). 1024 with a 4.5
    // texel blur gives the same softness as 2048 with 9, at a quarter of the
    // cost; the blur's sample count matters as much as the map size.
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { near: 0.5, far: 10, left: -2.3, right: 2.3, top: 2.3, bottom: -2.3 });
    if (coarse) { key.shadow.bias = -0.0005; key.shadow.normalBias = 0.012; }
    else { key.shadow.radius = 4.5; key.shadow.blurSamples = 10; key.shadow.bias = -0.0002; }
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xdbe6ff, 1.0);
    rim.position.set(-2.4, 2.2, -2.8);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffdcc4, 0.35);
    fill.position.set(-2.6, 0.8, 2);
    scene.add(fill);
    // One warm light for all candles. It always exists (only its intensity
    // changes): a changing light count makes three.js recompile every shader.
    const glow = new THREE.PointLight(0xff9a40, 0, 1.4, 1.5);
    scene.add(glow);

    // Backdrop, table and props; rebuilt when the page theme changes.
    let set = buildStudioSet(currentTheme(), -STAND_H);
    scene.add(set);
    const themeObserver = new MutationObserver(() => {
      scene.remove(set); disposeObject(set);
      set = buildStudioSet(currentTheme(), -STAND_H);
      scene.add(set);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    // Ambient occlusion, depth of field and bloom on capable devices.
    let fx = null;
    if (!coarse) {
      try { fx = createPostFx(renderer, scene, camera, W, H); fx.setPixelRatio(pixelRatio); } catch { fx = null; }
    }

    // Rotation state (declared before the animations that read it).
    const IDLE_SPEED = reduceMotion ? 0 : 0.22;
    let dragging = false, pointerType = 'mouse', lastX = 0, lastY = 0, lastT = 0;
    let rot = -0.5, vel = IDLE_SPEED, idleSince = 0;
    // `home` is the angle the camera drifts back to after a drag.
    let home = topRef.current ? ELEV_TOP : ELEV_DEFAULT;
    let elev = home, elevTarget = home;

    // Assembly: parts drop onto the stand one after another.
    let assembly = null;
    const startAssembly = (roles) => {
      if (reduceMotion) return;
      assembly = { start: performance.now(), roles };
    };
    const runAssembly = (now, m) => {
      if (!assembly) return;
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

    // Cutting: a knife comes down along each cut line, then the slice slides
    // out. The cake turns so the cut faces the camera.
    let cutting = null;
    const STROKE = 950, OUT = 380, SLIDE = 800;
    const startCut = (m) => {
      if (reduceMotion || !m.slice || !m.knife) return;
      const knife = buildKnife(m.knife.bladeLen);
      setKnifeOpacity(knife, 0);
      m.group.add(knife);
      m.slice.position.copy(m.sliceHome.pos);
      m.slice.rotation.y = m.sliceHome.ry;
      cutting = { start: performance.now(), m, knife };
    };
    const runCut = (now) => {
      if (!cutting) return false;
      const { m, knife } = cutting;
      const strokes = m.knife.strokes;
      // A frame's timestamp can be a little earlier than the start.
      const el = Math.max(0, now - cutting.start);
      const high = m.topY + 0.34;
      const n = strokes.length;
      if (el < n * STROKE) {
        const i = Math.floor(el / STROKE), tt = (el - i * STROKE) / STROKE;
        const s = strokes[i], next = strokes[Math.min(n - 1, i + 1)];
        let x = s.x, z = s.z, ry = s.ry, y;
        if (tt < 0.45) y = THREE.MathUtils.lerp(high, 0.004, easeInOutCubic(tt / 0.45));
        else if (tt < 0.6) y = 0.004;
        else {
          const k = easeInOutCubic((tt - 0.6) / 0.4);
          y = THREE.MathUtils.lerp(0.004, high, k);
          if (i < n - 1) { x += (next.x - x) * k; z += (next.z - z) * k; ry += (next.ry - ry) * k; }
        }
        // A little back-and-forth along the blade while it goes through.
        const saw = tt < 0.65 ? Math.sin(tt * Math.PI * 4) * 0.018 : 0;
        knife.position.set(x + Math.cos(ry) * saw, y, z - Math.sin(ry) * saw);
        knife.rotation.set(0, ry, 0);
        setKnifeOpacity(knife, Math.min(1, el / 180));
        return true;
      }
      const after = el - n * STROKE;
      if (after < OUT) {
        const k = after / OUT;
        knife.position.y = high + k * 0.25;
        setKnifeOpacity(knife, 1 - k);
        return true;
      }
      if (knife.parent) { knife.parent.remove(knife); disposeObject(knife); }
      const k = Math.min(1, (after - OUT) / SLIDE);
      const e = easeOutCubic(k);
      m.slice.position.lerpVectors(m.sliceHome.pos, m.sliceFinal.pos, e);
      m.slice.rotation.y = THREE.MathUtils.lerp(m.sliceHome.ry, m.sliceFinal.ry, e);
      if (k >= 1) { cutting = null; idleSince = performance.now(); return false; }
      return true;
    };

    const placeModel = (model) => {
      scene.add(model.group, model.plate);
      // The table catches the shadow here; the stand's own floor is for
      // the option pictures.
      const floor = model.plate.getObjectByName('shadow-floor');
      if (floor) floor.visible = false;
      setCakeText(model, useCakeStore.getState().cakeText);
      glow.intensity = model.flames.length ? 0.4 : 0;
      glow.position.y = model.topY + 0.2;
      fitCamera(camera, model.bounds);
    };

    // Shaders are compiled before a model is shown, in the background where
    // the browser can (KHR_parallel_shader_compile): the old cake stays on
    // screen meanwhile instead of the page freezing. A model is disposed only
    // after the next frame is drawn without it: disposing first would drop
    // the compiled programs its successor shares, and compile them again.
    // (Not renderer.compileAsync: in r160 it throws when a material is
    // disposed while it waits, which happens when choices change quickly.)
    const prepare = (objects) => {
      const mats = new Set();
      try {
        objects.forEach((o) => renderer.compile(o, camera, scene)?.forEach((m) => mats.add(m)));
      } catch { return Promise.resolve(); }
      const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
      return new Promise((resolve) => {
        const check = () => {
          if (disposed || !parallel) { resolve(); return; }
          for (const m of mats) {
            const program = renderer.properties.get(m).currentProgram;
            if (!program || program.isReady()) mats.delete(m);
          }
          if (mats.size) setTimeout(check, 10); else resolve();
        };
        check();
      });
    };
    const disposeQueue = [];
    const retire = (model) => { if (model) disposeQueue.push(model); };
    const flushRetired = () => {
      while (disposeQueue.length) {
        const m = disposeQueue.pop();
        disposeObject(m.group); disposeObject(m.plate);
      }
    };
    let pending = null; // the newest model still compiling

    const view = {
      model: null,
      setTop(on) { home = on ? ELEV_TOP : ELEV_DEFAULT; elevTarget = home; },
      setModel(model, prev, sel) {
        if (pending) retire(pending); // a newer choice replaces it
        pending = model;
        prepare([model.group, model.plate]).then(() => {
          if (pending !== model || disposed) return;
          pending = null;
          const old = view.model;
          cutting = null; // its knife goes with the old model
          if (old) { scene.remove(old.group, old.plate); retire(old); }
          view.model = model;
          placeModel(model);
          if (prev && !prev.cut && sel.cut) startCut(model);
          startAssembly(rolesFor(prev, sel));
        });
      },
    };
    viewRef.current = view;

    const st = useCakeStore.getState();
    const first = {
      shape: st.shape, size: st.size, filling: st.filling, cream: st.cream,
      decorations: st.decorations, digits: digitsOf(st.cakeText), cut: cutRef.current,
    };
    view.model = buildCakeModel({ ...first, hasText: st.cakeText.trim().length > 0 });
    prevSel.current = first;
    placeModel(view.model);

    // Rotation with inertia (a flick keeps it spinning), a slow idle spin,
    // mouse tilt, and a camera that flies in on first show. Nothing is drawn
    // until the shaders are ready, so the first frame does not block the page.
    let intro = 0, ready = false, disposed = false;
    prepare([scene]).then(() => {
      if (disposed) return;
      ready = true;
      intro = reduceMotion ? 0 : performance.now();
      startAssembly(null);
    });
    let time = 0, prev = performance.now(), visible = true, frame, lastDraw = 0;
    const pos = new THREE.Vector3();

    // `force`: draw now whatever the frame pacing says (after a resize,
    // which clears the canvas: left alone it would flash empty).
    const draw = (now, force = false) => {
      if (!ready || (!visible && !force)) { prev = now; return; } // compiling or off-screen: skip the work
      // Only the slow idle spin is going on: 30 frames a second are enough
      // and halve the work (and the battery drain).
      const calm = !dragging && !assembly && !cutting && Math.abs(vel) <= IDLE_SPEED + 0.01
        && Math.abs(elevTarget - elev) < 0.002 && (!intro || now - intro > 1600);
      if (calm && !force && now - lastDraw < 30) return;
      lastDraw = now;
      const frameMs = now - prev;
      const dt = Math.min(0.05, Math.max(0, frameMs / 1000)); // a forced draw can run ahead of the next rAF time
      prev = now;
      time += dt;
      const m = view.model;
      const isCutting = runCut(now);
      if (isCutting && !dragging) {
        // Turn the cut towards the camera (the nearest way round).
        const target = CUT_VIEW + Math.round((rot - CUT_VIEW) / (Math.PI * 2)) * Math.PI * 2;
        rot += (target - rot) * (1 - Math.exp(-dt * 4));
        vel = 0;
        idleSince = now;
      } else if (!dragging) {
        const target = now - idleSince > 1500 ? IDLE_SPEED : 0;
        vel += (target - vel) * (1 - Math.exp(-dt * 2.2));
        rot += vel * dt;
        if (now - idleSince > 2500) elevTarget += (home - elevTarget) * (1 - Math.exp(-dt * 1.5));
      }
      elev += (elevTarget - elev) * (1 - Math.exp(-dt * 8));

      m.group.rotation.y = rot;
      m.plate.rotation.y = rot;
      runAssembly(now, m);

      for (const f of m.flames) {
        const s = 1 + Math.sin(time * 9 + f.position.x * 13) * 0.12;
        f.scale.set(s, 1 + Math.sin(time * 6.3 + f.position.z * 7) * 0.08, s);
      }
      if (m.flames[0]) {
        m.flames[0].material.emissiveIntensity = 2.2 + Math.sin(time * 11) * 0.35;
        glow.intensity = 0.4 + Math.sin(time * 13) * 0.06;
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

      if (fx?.enabled) {
        fx.render(dt);
        // Calm frames are drawn every other refresh on purpose, so they are
        // judged against a 30 fps budget instead of 60.
        if (p >= 1 && !force) fx.track(frameMs / (calm ? 40 : 24), now);
      } else {
        renderer.render(scene, camera);
      }
      flushRetired();
    };
    const animate = (now = performance.now()) => {
      frame = requestAnimationFrame(animate);
      draw(now);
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

    // Resizing clears the canvas, so the new size is drawn at once, before
    // the browser paints; otherwise it shows empty for a frame (the blink
    // phones had while scrolling, when the address bar changes the height).
    let sizeW = W, sizeH = H;
    const ro = new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h || (w === sizeW && h === sizeH)) return;
      sizeW = w; sizeH = h;
      renderer.setSize(w, h, false);
      fx?.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fitCamera(camera, view.model.bounds);
      draw(performance.now(), true);
    });
    ro.observe(host);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    io.observe(host);

    const onContextLost = () => setContextLost(true);
    canvas.addEventListener('webglcontextlost', onContextLost);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      if (pending) retire(pending);
      flushRetired();
      ro.disconnect();
      io.disconnect();
      themeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      host.removeEventListener('keydown', onKey);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      fx?.dispose();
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
      <div className={styles.tools}>
        <button
          type="button"
          className={`${styles.cutBtn} ${topView ? styles.cutOn : ''}`}
          aria-pressed={topView}
          onClick={() => setTopView(!topView)}
        >
          <Icon name="top" size={18} />
          <span>{B.topView}</span>
        </button>
        {filling && (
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
      </div>
      <div className={styles.hint} aria-hidden="true">
        <Icon name="rotate" size={14} /> {B.dragRotate}
      </div>
    </div>
  );
}
