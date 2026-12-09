import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { shallow } from 'zustand/shallow';
import useCakeStore from '../../store/cakeStore';
import { useLang } from '../../i18n';
import { buildCakeModel, setCakeText, disposeObject } from './cakeScene';
import styles from './Cake3DViewer.module.css';

// Camera looks at the cake from the front and above, so the top (where the
// message and decorations are) is clearly visible.
const VIEW_DIR = new THREE.Vector3(0, 1.45, 2.0).normalize();
const FOV = 40;

// Moves the camera so the whole cake (plate and candles included) fits the
// canvas, whatever the size and the aspect ratio of the canvas.
function fitCamera(camera, bounds) {
  const target = new THREE.Vector3(0, bounds.height * 0.42, 0);
  const sphere = Math.hypot(bounds.radius, bounds.height * 0.6);
  const vFov = THREE.MathUtils.degToRad(FOV) / 2;
  const hFov = Math.atan(Math.tan(vFov) * camera.aspect);
  const dist = (sphere / Math.sin(Math.min(vFov, hFov))) * 0.95;
  camera.position.copy(target).addScaledVector(VIEW_DIR, dist);
  camera.lookAt(target);
  camera.userData.baseY = camera.position.y;
}

export default function Cake3DViewer() {
  const hostRef = useRef(null);
  const viewRef = useRef(null); // { scene, camera, model }
  const [contextLost, setContextLost] = useState(false);
  const { t } = useLang();

  // Only what the model depends on. The text itself is applied separately,
  // without rebuilding the cake on every keystroke.
  const { shape, size, filling, cream, decorations, hasText } = useCakeStore(
    (s) => ({
      shape: s.shape, size: s.size, filling: s.filling, cream: s.cream,
      decorations: s.decorations, hasText: s.cakeText.trim().length > 0,
    }),
    shallow,
  );
  const cakeText = useCakeStore((s) => s.cakeText);

  // Rebuild the model when the selections change.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const old = view.model;
    view.model = buildCakeModel({ shape, size, filling, cream, decorations, hasText });
    if (old) {
      view.model.group.rotation.y = old.group.rotation.y;
      view.scene.remove(old.group, old.plate);
      disposeObject(old.group); disposeObject(old.plate);
    }
    view.scene.add(view.model.group, view.model.plate);
    setCakeText(view.model, useCakeStore.getState().cakeText);
    view.glow.intensity = size ? 0.25 : 0;
    view.glow.position.y = view.model.topY + 0.2;
    fitCamera(view.camera, view.model.bounds);
  }, [shape, size, filling, cream, decorations, hasText]);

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

    // Each mount gets its own <canvas>: the cleanup below destroys the WebGL
    // context, and a context lost that way can never be reused (React's
    // StrictMode remounts every component once in development). If WebGL is
    // missing the constructor throws and the ErrorBoundary shows a picture.
    const renderer = new THREE.WebGLRenderer({ antialias: !coarse, alpha: true, powerPreference: 'high-performance' });
    const canvas = renderer.domElement;
    canvas.className = styles.canvas;
    host.appendChild(canvas);
    const W = host.clientWidth || 400, H = host.clientHeight || 340;
    renderer.setSize(W, H, false);
    // Phones: fewer pixels and a smaller shadow map keep the frame rate up.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.01, 100);

    scene.add(new THREE.AmbientLight(0xfff5e0, 0.65));
    const key = new THREE.DirectionalLight(0xfff8ee, 2.0);
    key.position.set(2.5, 4, 2.5);
    key.castShadow = true;
    const shadowSize = coarse ? 512 : 1024;
    key.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(key.shadow.camera, { near: 0.1, far: 14, left: -2.5, right: 2.5, top: 2.5, bottom: -2.5 });
    key.shadow.bias = -0.001;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xc8e0ff, 0.75);
    rim.position.set(-2, 2, -2);
    scene.add(rim);
    const fill = new THREE.PointLight(0xffe8cc, 0.28, 5);
    fill.position.set(0, -1.2, 0);
    scene.add(fill);
    // One warm light for the candles. It always exists (only its intensity
    // changes) so the number of lights never changes; a changing light count
    // makes three.js recompile every material, which stutters on phones.
    const glow = new THREE.PointLight(0xff8833, 0, 0.9);
    scene.add(glow);

    viewRef.current = { scene, camera, glow, model: null };

    // Build from the current selections: when the viewer is re-mounted
    // (e.g. after "Edit cake" on the order form) the preview must not reset.
    const st = useCakeStore.getState();
    const model = buildCakeModel({
      shape: st.shape, size: st.size, filling: st.filling, cream: st.cream,
      decorations: st.decorations, hasText: st.cakeText.trim().length > 0,
    });
    viewRef.current.model = model;
    scene.add(model.group, model.plate);
    setCakeText(model, st.cakeText);
    glow.intensity = st.size ? 0.25 : 0;
    glow.position.y = model.topY + 0.2;
    fitCamera(camera, model.bounds);

    // Rotation: auto-spin plus drag. Pointer events cover mouse, touch and pen.
    let dragging = false, lastX = 0, targetRot = 0, rot = 0, time = 0, visible = true;
    let frame;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      if (!visible) return; // off-screen: skip the work
      time += 0.016;
      if (!dragging) targetRot += 0.004;
      rot += (targetRot - rot) * 0.055;
      const { model: m } = viewRef.current;
      m.group.rotation.y = rot;
      for (const f of m.flames) {
        f.scale.set(1 + Math.sin(time * 8.5 + f.position.x * 12) * 0.13, 1 + Math.sin(time * 6.3) * 0.07, 1 + Math.cos(time * 7.2 + f.position.z * 11) * 0.11);
      }
      if (m.flames[0]) m.flames[0].material.emissiveIntensity = 0.75 + Math.sin(time * 10) * 0.18;
      camera.position.y = camera.userData.baseY + Math.sin(time * 0.35) * 0.018;
      renderer.render(scene, camera);
    };
    animate();

    const onDown = (e) => { dragging = true; lastX = e.clientX; };
    const onMove = (e) => {
      if (!dragging) return;
      targetRot += (e.clientX - lastX) * 0.009;
      lastX = e.clientX;
    };
    const onUp = () => { dragging = false; };
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') { targetRot -= 0.4; e.preventDefault(); }
      if (e.key === 'ArrowRight') { targetRot += 0.4; e.preventDefault(); }
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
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

    // A lost GPU context (driver reset, too many tabs) would leave a frozen
    // canvas; hand over to the 2D fallback of the surrounding ErrorBoundary.
    const onContextLost = () => setContextLost(true);
    canvas.addEventListener('webglcontextlost', onContextLost);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      host.removeEventListener('keydown', onKey);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      // Free GPU memory, then the WebGL context itself; otherwise repeated
      // visits leak contexts until the browser refuses to create more.
      disposeObject(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      viewRef.current = null;
    };
  }, []);

  // Thrown during render so the ErrorBoundary around the viewer shows the 2D
  // preview.
  if (contextLost) throw new Error('WebGL context lost');

  return (
    <div className={styles.viewer} data-label={t.builder.preview3d}>
      <div
        ref={hostRef}
        className={styles.canvasHost}
        role="img"
        aria-label={`${t.builder.preview3d}. ${t.builder.dragRotate}`}
        tabIndex={0}
      />
      <div className={styles.hint} aria-hidden="true">{t.builder.dragRotate}</div>
    </div>
  );
}
