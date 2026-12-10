// Post-processing for the live preview on capable devices: ambient
// occlusion (soft shading in crevices and where pieces touch), a gentle
// bloom on the candle flames, then tone mapping. Everything comes with
// three.js itself.
//
// Cost: the occlusion needs its own depth/normal render of the scene, so it
// runs at half resolution (it is a soft effect; the upscale does not show).
// Depth of field was dropped: it drew the scene a third time for a barely
// visible blur.
//
// Quality adapts: if frames get slow, the occlusion goes first, then
// post-processing altogether (the model has its own baked contact shadows,
// so it still sits on the stand). Judged every half second, so a weak
// device recovers within a second or two instead of stuttering for long.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// Things that must not take part in the depth / normal pass: sprites
// (flame halos), see-through overlays (contact shadows, the message) and
// the backdrop.
const skipInGBuffer = (o) => o.isSprite || o.name === 'backdrop'
  || (o.isMesh && o.material && (o.material.alphaMap || (o.material.transparent && !o.material.depthWrite)));

class CakeGTAOPass extends GTAOPass {
  overrideVisibility() {
    super.overrideVisibility();
    this.scene.traverse((o) => { if (skipInGBuffer(o)) o.visible = false; });
  }

  // Half resolution: a quarter of the pixels for the normal/depth render,
  // the occlusion and its denoise.
  setSize(width, height) {
    super.setSize(Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2)));
  }
}

export function createPostFx(renderer, scene, camera, w, h) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const gtao = new CakeGTAOPass(scene, camera, w, h);
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.blendIntensity = 0.85;
  gtao.updateGtaoMaterial({ radius: 0.16, distanceExponent: 1.4, thickness: 1.2, scale: 1.25, samples: 8 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 8 });
  composer.addPass(gtao);

  // Only really bright pixels bloom (values are linear, before tone
  // mapping): the flames and the sharpest glints on glaze and gold.
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.5, 0.45, 2.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let level = 2; // 2 all, 1 no occlusion, 0 off
  let sum = 0, count = 0, windowStart = 0;

  return {
    get enabled() { return level > 0; },
    setSize(width, height) { composer.setSize(width, height); },
    setPixelRatio(pr) { composer.setPixelRatio(pr); },
    render(dt) { composer.render(dt); },
    // `load` is the frame time divided by its budget (1 = just on time).
    // Every half second: if frames were over budget on average, step down.
    track(load, now) {
      if (level === 0) return;
      if (!count) windowStart = now;
      sum += load; count += 1;
      if (now - windowStart < 500 || count < 6) return;
      const slow = sum / count > 1;
      sum = 0; count = 0;
      if (!slow) return;
      level -= 1;
      if (level === 1) gtao.enabled = false;
    },
    dispose() {
      composer.passes.forEach((p) => p.dispose?.());
      composer.dispose?.();
    },
  };
}
