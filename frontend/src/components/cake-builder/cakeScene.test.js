import { describe, it, expect } from 'vitest';
import { cakeDims, seededRandom, buildCakeModel, fillingPalette, creamPalette } from './cakeScene';

const base = {
  shape: { id: 1, slug: 'round', name: 'Круглый' },
  size: { id: 2, weight_kg: '2' },
  filling: { id: 3, name: 'Шоколад' },
  cream: { id: 4, name: 'Сливочный крем' },
  decorations: [],
};

describe('cake model', () => {
  it('caps huge sizes so the preview stays on screen', () => {
    expect(cakeDims(100, false)).toEqual(cakeDims(4, false));
    expect(cakeDims(100, false).layers).toBe(4);
    expect(cakeDims(undefined, false).layers).toBe(2); // no size yet: 1 kg look
  });

  it('places decorations the same way every time', () => {
    const a = seededRandom('deco-5'), b = seededRandom('deco-5');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('draws repeated pieces as a few instanced meshes', () => {
    const decorations = [{ id: 1, name: 'Ягоды' }, { id: 2, name: 'Свежие фрукты' }, { id: 3, name: 'Фигурки' }];
    const { group } = buildCakeModel({ ...base, decorations });
    let meshes = 0, pieces = 0;
    group.traverse((o) => { if (o.isMesh) { meshes++; pieces += o.isInstancedMesh ? o.count : 1; } });
    expect(pieces).toBeGreaterThan(300); // hundreds of berries, seeds, petals...
    expect(meshes).toBeLessThan(40);     // ...in a few dozen draw calls
  });

  it('matches standard items in any language and honours custom colours', () => {
    expect(fillingPalette({ name: 'Şokolad' })).toEqual(fillingPalette({ name: 'Chocolate' }));
    expect(creamPalette({ name: 'Шоколадный крем' }).top).toBe(0x2a0e04);
    expect(creamPalette({ name: 'Anything', color: '#336699' }).side).toBe(0x336699);
  });

  it('cuts a slice out of round and square cakes', () => {
    const square = { ...base, shape: { id: 2, slug: 'square', name: 'Квадратный' } };
    for (const shape of [base.shape, square.shape]) {
      const m = buildCakeModel({ ...base, shape, cut: true, decorations: [{ id: 1, name: 'Ягоды' }] });
      expect(m.cut).toBe(true);
      expect(m.slice).toBeTruthy();
      expect(m.slice.position.z).toBeGreaterThan(0); // pulled towards the viewer
    }
    expect(buildCakeModel(base).slice).toBeNull();
  });
});
