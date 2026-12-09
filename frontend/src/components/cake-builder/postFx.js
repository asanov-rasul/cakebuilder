// Post-processing for the live preview on capable devices: ambient
// occlusion (soft shading in crevices and where pieces touch), depth of
// field (props behind the cake out of focus), a gentle bloom on the candle
// flames, then tone mapping. Everything comes with three.js itself.
//
// Quality adapts: if frames get slow, depth of field goes first, then the
// occlusion, then post-processing altogether (the model has its own baked
// contact shadows, so it still sits on the stand).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// Things that must not take part in the depth / normal passes: sprites
// (flame halos), see-through overlays (contact shadows, the message) and
// the backdrop.
const skipInGBuffer = (o) => o.isSprite || o.name === 'backdrop'
  || (o.isMesh && o.material && (o.material.alphaMap || (o.material.transparent && !o.material.depthWrite)));

function withHidden(scene, fn) {
  const hidden = [];
  scene.traverse((o) => { if (o.visible && skipInGBuffer(o)) { o.visible = false; hidden.push(o); } });
  try { fn(); } finally { hidden.forEach((o) => { o.visible = true; }); }
}

class CakeGTAOPass extends GTAOPass {
  overrideVisibility() {
    super.overrideVisibility();
    this.scene.traverse((o) => { if (skipInGBuffer(o)) o.visible = false; });
  }
}

class CakeBokehPass extends BokehPass {
  render(renderer, writeBuffer, readBuffer, dt, mask) {
    // Depth without the overlays; the colour comes from readBuffer.
    withHidden(this.scene, () => super.render(renderer, writeBuffer, readBuffer, dt, mask));
  }
}

export function createPostFx(renderer, scene, camera, w, h) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const gtao = new CakeGTAOPass(scene, camera, w, h);
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.blendIntensity = 0.85;
  gtao.updateGtaoMaterial({ radius: 0.16, distanceExponent: 1.4, thickness: 1.2, scale: 1.25, samples: 16 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 16 });
  composer.addPass(gtao);

  const bokeh = new CakeBokehPass(scene, camera, { focus: 3, aperture: 0.0016, maxblur: 0.0075 });
  composer.addPass(bokeh);

  // Only really bright pixels bloom (values are linear, before tone
  // mapping): the flames and the sharpest glints on glaze and gold.
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.5, 0.45, 2.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let level = 3; // 3 all, 2 no depth of field, 1 no occlusion, 0 off
  const frames = [];
  let settledAt = 0;

  return {
    get enabled() { return level > 0; },
    setSize(width, height) { composer.setSize(width, height); },
    setPixelRatio(pr) { composer.setPixelRatio(pr); },
    // Keeps the depth of field focused on the cake.
    focusOn(distance) { bokeh.uniforms.focus.value = distance; },
    render(dt) { composer.render(dt); },
    // Average frame time over the last second; steps down when slow.
    track(frameMs, now) {
      if (level === 0 || now < settledAt) return;
      frames.push(frameMs);
      if (frames.length < 60) return;
      const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
      frames.length = 0;
      if (avg > 24) {
        level -= 1;
        if (level === 2) bokeh.enabled = false;
        if (level === 1) gtao.enabled = false;
        settledAt = now + 800; // let it settle before judging again
      }
    },
    dispose() {
      composer.passes.forEach((p) => p.dispose?.());
      composer.dispose?.();
    },
  };
}
