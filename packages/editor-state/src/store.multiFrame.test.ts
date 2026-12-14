import { describe, it, expect, beforeEach } from 'vitest';
import { createFrameLayer, createProject, createSceneObject, createVectorAsset } from '@savig/engine';
import { store } from './store';

function flipbook() {
  const p = createProject({ fps: 10, duration: 1 });
  const layer = createFrameLayer({ id: 'L', zOrder: 0, keys: [{ id: 'k1', time: 0 }, { id: 'k2', time: 0.5 }], end: 1 });
  const assets = ['a', 'b', 'c'].map((id) => createVectorAsset('rect', { id: `${id}-asset` }));
  const draw = (id: string, key: string, extra = {}) =>
    ({ ...createSceneObject(`${id}-asset`, { id, zOrder: 0 }), parentId: 'L', frameKeyId: key, ...extra });
  return { ...p, assets, objects: [layer, draw('a', 'k1'), draw('b', 'k2'), draw('c', 'k2', { locked: true })] };
}

beforeEach(() => store.getState().setProject(flipbook()));

describe('edit multiple frames', () => {
  it('turns on over the whole timeline, clamps the range, and turns off', () => {
    store.getState().setEditMultipleFrames(true);
    expect(store.getState().multiFrame).toEqual({ first: 1, last: 10 });
    store.getState().setMultiFrameRange(8, 0);
    expect(store.getState().multiFrame).toEqual({ first: 1, last: 8 });
    store.getState().setEditMultipleFrames(false);
    expect(store.getState().multiFrame).toBeNull();
    store.getState().setMultiFrameRange(2, 3); // ignored while off
    expect(store.getState().multiFrame).toBeNull();
  });

  it('selects the unlocked drawings exposed in the range', () => {
    store.getState().setEditMultipleFrames(true);
    store.getState().selectFramesInRange();
    expect(store.getState().selectedObjectIds.sort()).toEqual(['a', 'b']);
    store.getState().setMultiFrameRange(1, 5); // key k1 only (frames 1-5 = 0..0.5s)
    store.getState().selectFramesInRange();
    expect(store.getState().selectedObjectIds).toEqual(['a']);
    store.getState().setMultiFrameRange(9, 10);
    store.getState().selectFramesInRange();
    expect(store.getState().selectedObjectIds).toEqual(['b']);
  });

  it('a new document turns the mode off', () => {
    store.getState().setEditMultipleFrames(true);
    store.getState().newProject();
    expect(store.getState().multiFrame).toBeNull();
  });
});
