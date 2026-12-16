import { beforeEach, describe, expect, it } from 'vitest';
import { store } from './store';
import { selectActiveObjects } from './selectors';
import type { PathData } from '@savig/engine';

beforeEach(() => {
  store.getState().newProject();
});

const square = (x: number): PathData => ({
  closed: true,
  nodes: [{ anchor: { x, y: 0 } }, { anchor: { x: x + 50, y: 0 } }, { anchor: { x: x + 50, y: 50 } }, { anchor: { x, y: 50 } }],
});
const add = (x: number): string => {
  store.getState().addVectorPath(square(x), { fill: '#ff0000' });
  return store.getState().selectedObjectId!;
};
const obj = (id: string) => selectActiveObjects(store.getState()).find((o) => o.id === id)!;

describe('Copy Motion / Paste Motion', () => {
  it('copies one object motion and pastes it onto others at the playhead in one undo step', () => {
    const a = add(0);
    const b = add(200);
    const c = add(400);
    const s = store.getState();
    s.commitActiveScene(
      selectActiveObjects(s).map((o) =>
        o.id === a
          ? { ...o, tracks: { rotation: [{ time: 0, value: 0, easing: 'linear' as const }, { time: 1, value: 90, easing: 'easeOut' as const }] }, blendMode: 'multiply' as const }
          : o,
      ),
    );
    store.getState().selectObjects([a]);
    expect(store.getState().copyMotion()).toBe(true);
    store.getState().seek(0.5);
    expect(store.getState().time).toBe(0.5);
    store.getState().selectObjects([b, c]);
    const before = store.getState().history.past.length;
    expect(store.getState().pasteMotion()).toBe(2);
    expect(store.getState().history.past.length).toBe(before + 1);
    for (const id of [b, c]) {
      expect(obj(id).tracks.rotation!.map((k) => [k.time, k.value, k.easing])).toEqual([[0.5, 0, 'linear'], [1.5, 90, 'easeOut']]);
      expect(obj(id).blendMode).toBe('multiply');
    }
    store.getState().undo();
    expect(obj(b).tracks.rotation).toBeUndefined();
  });

  it('Paste Properties pastes only the ticked parts', () => {
    const a = add(0);
    const b = add(200);
    const s = store.getState();
    s.commitActiveScene(
      selectActiveObjects(s).map((o) =>
        o.id === a ? { ...o, tracks: { x: [{ time: 0, value: 0, easing: 'linear' as const }, { time: 1, value: 100, easing: 'linear' as const }] }, base: { ...o.base, opacity: 0.5 } } : o,
      ),
    );
    store.getState().selectObjects([a]);
    store.getState().copyMotion();
    store.getState().selectObjects([b]);
    expect(store.getState().pasteMotion({ parts: ['opacity'], staticValues: true })).toBe(1);
    expect(obj(b).tracks.x).toBeUndefined();
    expect(obj(b).base.opacity).toBe(0.5);
  });

  it('toasts when there is nothing to paste', () => {
    add(0);
    expect(store.getState().pasteMotion()).toBe(0);
    expect(store.getState().toasts[0].message).toMatch(/Copy Motion/);
  });
});
