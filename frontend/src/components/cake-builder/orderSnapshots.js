// Pictures of one ordered cake from several sides (and cut open), drawn by
// the same 3D engine as the builder. Used by the confectioner's order card
// and the customer's status page. A renderer is made for the call and
// destroyed afterwards, so a printed card leaves nothing running.
import * as THREE from 'three';
import { buildCakeModel, setCakeText, disposeObject } from './cakeScene';
import { createStudioEnvironment } from './studio';

const FOV = 30;

// Everything buildCakeModel needs, from what the server stored with the
// order. Orders placed before the "render" block existed are rebuilt from
// the option names (colours then come from the name presets).
export function cakeStateFromOrder(order) {
  const c = order.cake_config || {};
  const r = c.render;
  const text = order.cake_text || c.text || '';
  const digits = (text.match(/\d{1,2}/) || [''])[0];
  if (r) {
    return {
      shape: r.shape || { slug: 'round', name: 'round' },
      size: r.size || { weight_kg: Number(order.cake_size_kg) || 1 },
      filling: r.filling, cream: r.cream,
      decorations: r.decorations || [],
      hasText: Boolean(text.trim()), digits, text,
    };
  }
  const shapeName = c.shape || order.cake_shape || '';
  return {
    shape: { slug: /square|квадрат|kwadrat|inedördül/i.test(shapeName) ? 'square' : 'round', name: shapeName },
    size: { weight_kg: Number(c.size_kg || order.cake_size_kg) || 1 },
    filling: (c.filling || order.cake_filling) ? { name: c.filling || order.cake_filling } : null,
    cream: (c.cream || order.cake_cream) ? { name: c.cream || order.cake_cream } : null,
    decorations: (c.decorations || order.cake_decorations || []).map((name, i) => ({ id: i + 1, name })),
    hasText: Boolean(text.trim()), digits, text,
  };
}

// view: [yaw of the cake in degrees, camera elevation, cut?]
const VIEWS = {
  front: [0, 20, false],
  right: [-90, 20, false],
  back: [180, 20, false],
  left: [90, 20, false],
  top: [0, 72, false],
  cut: [-28.6, 22, true], // the cut turned to face the camera
};

// Returns { [view]: dataURL } for the requested views. Rejects without WebGL.
export async function renderCakeViews(state, views = Object.keys(VIEWS), size = 520) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const env = createStudioEnvironment(renderer);
    scene.environment = env;
    scene.add(new THREE.HemisphereLight(0xfff4e6, 0x5a3a2c, 0.35));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(1.5, 4.4, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { near: 0.5, far: 10, left: -2, right: 2, top: 2, bottom: -2 });
    key.shadow.normalBias = 0.012;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xdbe6ff, 1.0);
    rim.position.set(-2.4, 2.2, -2.8);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffdcc4, 0.4);
    fill.position.set(-2.6, 0.8, 2);
    scene.add(fill);
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 50);

    const out = {};
    for (const name of views) {
      const [yaw, elev, cut] = VIEWS[name];
      const model = buildCakeModel({ ...state, cut });
      if (state.text && !cut) setCakeText(model, state.text);
      const { group, plate, bounds } = model;
      group.rotation.y = plate.rotation.y = THREE.MathUtils.degToRad(yaw);
      scene.add(group, plate);

      const h = bounds.height - bounds.bottom;
      const target = new THREE.Vector3(0, bounds.bottom + h * (elev > 50 ? 0.45 : 0.5), 0);
      const radius = Math.hypot(bounds.radius, h * 0.5) * (elev > 50 ? 0.86 : 0.8);
      const dist = radius / Math.sin(THREE.MathUtils.degToRad(FOV) / 2);
      const el = THREE.MathUtils.degToRad(elev);
      camera.position.set(0, Math.sin(el), Math.cos(el)).multiplyScalar(dist).add(target);
      camera.lookAt(target);

      renderer.render(scene, camera);
      out[name] = renderer.domElement.toDataURL('image/png');
      scene.remove(group, plate);
      disposeObject(group); disposeObject(plate);
      // Let the page breathe between pictures.
      await new Promise((r) => setTimeout(r, 0));
    }
    env.dispose();
    return out;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
