import { beforeEach, describe, expect, it } from 'vitest';
import { store } from './store';
import { pathBounds, type PathData, type VectorAsset } from '@savig/engine';

beforeEach(() => {
  store.getState().newProject();
});

const square = (x: number, s: number): PathData => ({
  closed: true,
  nodes: [{ anchor: { x, y: 0 } }, { anchor: { x: x + s, y: 0 } }, { anchor: { x: x + s, y: s } }, { anchor: { x, y: s } }],
});
const add = (p: PathData): string => {
  store.getState().addVectorPath(p, { fill: '#ff0000' });
  return store.getState().selectedObjectId!;
};
const assetOf = (id: string): VectorAsset => {
  const s = store.getState().history.present;
  const o = s.objects.find((x) => x.id === id)!;
  return s.assets.find((a) => a.id === o.assetId) as VectorAsset;
};

describe('modifyShape', () => {
  it('smooths every selected path in one undo step', () => {
    const a = add(square(0, 100));
    const b = add(square(200, 100));
    store.getState().selectObjects([a, b]);
    const before = store.getState().history.past.length;
    expect(store.getState().modifyShape({ kind: 'smooth' })).toBe(2);
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(assetOf(a).path!.nodes.some((n) => n.in || n.out)).toBe(true);
    expect(assetOf(b).path!.nodes.some((n) => n.in || n.out)).toBe(true);
    store.getState().undo();
    expect(assetOf(a).path!.nodes.every((n) => !n.in && !n.out)).toBe(true);
  });

  it('expands and insets a fill', () => {
    const a = add(square(0, 100));
    store.getState().modifyShape({ kind: 'expand', distance: 10 });
    expect(pathBounds(assetOf(a).path!).width).toBeCloseTo(120, 0);
    store.getState().modifyShape({ kind: 'expand', distance: -20 });
    expect(Math.abs(pathBounds(assetOf(a).path!).width - 80)).toBeLessThan(1);
  });

  it('toasts and leaves locked shapes alone', () => {
    const a = add(square(0, 100));
    store.getState().toggleObjectLock(a);
    store.getState().selectObject(a);
    expect(store.getState().modifyShape({ kind: 'straighten' })).toBe(0);
    expect(store.getState().toasts[0]?.message).toMatch(/locked/);
  });

  it('an inset that removes the whole shape changes nothing', () => {
    add(square(0, 10));
    const past = store.getState().history.past.length;
    expect(store.getState().modifyShape({ kind: 'expand', distance: -50 })).toBe(0);
    expect(store.getState().history.past.length).toBe(past);
  });
});
