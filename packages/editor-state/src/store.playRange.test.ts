import { beforeEach, describe, expect, it } from 'vitest';
import { createKeyframe, createProject, createSceneObject } from '@savig/engine';
import { store } from './store';

beforeEach(() => {
  store.getState().newProject();
  const obj = createSceneObject('a', { id: 'o1', tracks: { x: [createKeyframe(0, 0), createKeyframe(0.5, 10), createKeyframe(1, 50), createKeyframe(2, 100)] } });
  store.getState().setProject({ ...createProject(), objects: [obj] });
});

describe('loop playback range', () => {
  it('turns on over the whole timeline, moves its ends, and turns off', () => {
    const fps = store.getState().history.present.meta.fps;
    store.getState().setPlayRange(true);
    expect(store.getState().playRange).toEqual({ first: 1, last: 2 * fps });
    store.getState().setPlayRangeFrames(20, 5);
    expect(store.getState().playRange).toEqual({ first: 5, last: 20 });
    store.getState().setPlayRange(false);
    expect(store.getState().playRange).toBeNull();
    store.getState().setPlayRangeFrames(1, 3); // no-op while off
    expect(store.getState().playRange).toBeNull();
  });

  it('takes a selected key range', () => {
    const fps = store.getState().history.present.meta.fps;
    store.getState().selectKeyRange({ objectIds: ['o1'], start: 0.4, end: 1.1 });
    store.getState().setPlayRange(true);
    expect(store.getState().playRange).toEqual({ first: 0.5 * fps + 1, last: fps });
  });

  it('never touches the document or its undo history', () => {
    const before = store.getState().history;
    store.getState().setPlayRange(true);
    store.getState().toggleFrameThumbnails();
    expect(store.getState().history).toBe(before);
    expect(store.getState().frameThumbnails).toBe(true);
  });
});

describe('view rotation', () => {
  it('normalises to (-180, 180] and never touches the document', () => {
    const before = store.getState().history;
    store.getState().setViewRotation(270);
    expect(store.getState().viewRotation).toBe(-90);
    store.getState().setViewRotation(-540);
    expect(store.getState().viewRotation).toBe(180);
    store.getState().setViewRotation(Number.NaN);
    expect(store.getState().viewRotation).toBe(180);
    store.getState().setViewRotation(0);
    expect(store.getState().viewRotation).toBe(0);
    expect(store.getState().history).toBe(before);
  });
});

describe('setAccessibility', () => {
  it('sets and clears fields on the selection in one undo step each', () => {
    store.getState().selectObjects(['o1']);
    const before = store.getState().history.past.length;
    store.getState().setAccessibility({ name: 'Logo', tabIndex: 3 });
    expect(store.getState().history.present.objects[0].a11y).toEqual({ name: 'Logo', tabIndex: 3 });
    expect(store.getState().history.past.length).toBe(before + 1);
    store.getState().setAccessibility({ name: '', tabIndex: null });
    expect('a11y' in store.getState().history.present.objects[0]).toBe(false);
    store.getState().setAccessibility({ name: '' }); // nothing to change: no undo step
    expect(store.getState().history.past.length).toBe(before + 2);
  });
});
