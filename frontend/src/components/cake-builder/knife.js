// A cake knife for the cut animation. Local frame: the blade lies in the xy
// plane, cutting edge at y = 0, tip at the origin and the handle towards -x.
import * as THREE from 'three';

export function buildKnife(bladeLen) {
  const knife = new THREE.Group();
  const H = 0.052; // blade height at the heel
  const steel = new THREE.MeshPhysicalMaterial({
    color: 0xdfe3e8, metalness: 1, roughness: 0.16, clearcoat: 0.4, transparent: true, side: THREE.DoubleSide,
  });
  const wood = new THREE.MeshPhysicalMaterial({ color: 0x3b2417, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3, transparent: true });
  const rivet = new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 1, roughness: 0.25, transparent: true });

  // Blade: straight spine, edge rising in a curve to the tip.
  const s = new THREE.Shape();
  s.moveTo(0, H * 0.55);
  s.quadraticCurveTo(-bladeLen * 0.06, 0.004, -bladeLen * 0.25, 0);
  s.lineTo(-bladeLen, 0);
  s.lineTo(-bladeLen, H);
  s.lineTo(-bladeLen * 0.12, H * 0.92);
  s.quadraticCurveTo(-bladeLen * 0.02, H * 0.85, 0, H * 0.55);
  const bladeGeo = new THREE.ExtrudeGeometry(s, { depth: 0.0024, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0008, bevelSegments: 1, curveSegments: 12 });
  bladeGeo.translate(0, 0, -0.0012);
  const blade = new THREE.Mesh(bladeGeo, steel);
  blade.castShadow = true;

  const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.014, H * 0.8, 0.012), steel);
  bolster.position.set(-bladeLen - 0.007, H * 0.55, 0);

  const handleGeo = new THREE.CapsuleGeometry(0.0125, 0.13, 4, 12);
  handleGeo.rotateZ(Math.PI / 2);
  handleGeo.scale(1, 1.25, 0.85);
  const handle = new THREE.Mesh(handleGeo, wood);
  handle.position.set(-bladeLen - 0.014 - 0.078, H * 0.58, 0);
  handle.castShadow = true;
  knife.add(blade, bolster, handle);
  for (const dx of [-0.035, 0.0, 0.035]) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.0245, 10), rivet);
    r.rotation.x = Math.PI / 2;
    r.position.set(handle.position.x + dx, handle.position.y, 0);
    knife.add(r);
  }
  knife.userData.materials = [steel, wood, rivet];
  return knife;
}

export function setKnifeOpacity(knife, a) {
  for (const m of knife.userData.materials) { m.opacity = a; m.depthWrite = a > 0.99; }
  knife.visible = a > 0.001;
}
