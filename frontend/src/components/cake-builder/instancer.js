// Collects many copies of the same small piece (berry, seed, rosette...) and
// turns each kind into one InstancedMesh, so a decorated cake is a few dozen
// draw calls instead of hundreds of meshes.
import * as THREE from 'three';

const dummy = new THREE.Object3D();

export class Instancer {
  constructor() { this.kinds = new Map(); }

  // `rot` is [x, y, z] or [x, y, z, order]; `scale` is a number or [x, y, z]; `color` is optional but must then be
  // given for every copy of that kind. `make` returns { geometry, material,
  // shadow? } and is called once per kind.
  add(key, make, pos, rot = [0, 0, 0], scale = 1, color) {
    let kind = this.kinds.get(key);
    if (!kind) { kind = { make, items: [] }; this.kinds.set(key, kind); }
    kind.items.push({ pos, rot, scale, color });
  }

  get size() {
    let n = 0;
    for (const k of this.kinds.values()) n += k.items.length;
    return n;
  }

  // Moves the copies for which take(item) is true into a new Instancer
  // (e.g. the pieces that sit on a cut slice and leave with it).
  split(take) {
    const out = new Instancer();
    for (const [key, kind] of this.kinds) {
      const moved = kind.items.filter(take);
      if (!moved.length) continue;
      kind.items = kind.items.filter((it) => !take(it));
      out.kinds.set(key, { make: kind.make, items: moved });
    }
    return out;
  }

  // Drops the copies for which keep(item) is false.
  filter(keep) {
    for (const kind of this.kinds.values()) kind.items = kind.items.filter(keep);
  }

  build(group) {
    const color = new THREE.Color();
    for (const { make, items } of this.kinds.values()) {
      if (!items.length) continue;
      const { geometry, material, shadow = true } = make();
      const mesh = new THREE.InstancedMesh(geometry, material, items.length);
      items.forEach((it, i) => {
        dummy.position.set(...it.pos);
        dummy.rotation.set(it.rot[0], it.rot[1], it.rot[2], it.rot[3] || 'XYZ');
        if (Array.isArray(it.scale)) dummy.scale.set(...it.scale); else dummy.scale.setScalar(it.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (it.color !== undefined) mesh.setColorAt(i, color.setHex(it.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    return group;
  }
}
