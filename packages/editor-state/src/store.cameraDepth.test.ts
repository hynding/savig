import { describe, it, expect, beforeEach } from 'vitest';
import { CAMERA_DEPTH_MIN, createGroupObject, createProject, createSceneObject, createVectorAsset } from '@savig/engine';
import { store } from './store';

function doc() {
  const p = createProject({ width: 400, height: 300 });
  const asset = createVectorAsset('rect', { id: 'r-asset' });
  return {
    ...p,
    assets: [asset],
    objects: [
      createGroupObject({ id: 'g', name: 'Sky', zOrder: 0, anchorX: 0, anchorY: 0 }),
      { ...createSceneObject('r-asset', { id: 'a', zOrder: 1 }), parentId: 'g' },
      createSceneObject('r-asset', { id: 'b', zOrder: 2 }),
      createSceneObject('r-asset', { id: 'locked', zOrder: 3, locked: true }),
    ],
  };
}

const obj = (id: string) => store.getState().history.present.objects.find((o) => o.id === id)!;

beforeEach(() => store.getState().setProject(doc()));

describe('camera depth in the editor (roadmap 16)', () => {
  it('sets, clamps and clears depth as one named undo step each', () => {
    store.getState().selectObject('b');
    store.getState().setObjectDepth(600);
    expect(obj('b').depth).toBe(600);
    expect(store.getState().historyLabels.present).toBe('Set object depth');
    store.getState().setObjectDepth(-99999);
    expect(obj('b').depth).toBe(CAMERA_DEPTH_MIN);
    const before = store.getState().history.past.length;
    store.getState().setObjectDepth(CAMERA_DEPTH_MIN); // no change -> no commit
    expect(store.getState().history.past.length).toBe(before);
    store.getState().setObjectDepth(null);
    expect('depth' in obj('b')).toBe(false);
    store.getState().undo();
    expect(obj('b').depth).toBe(CAMERA_DEPTH_MIN);
  });

  it('attaches to the camera and back', () => {
    store.getState().setAttachToCamera(true, ['b']);
    expect(obj('b').attachToCamera).toBe(true);
    store.getState().setAttachToCamera(false, ['b']);
    expect('attachToCamera' in obj('b')).toBe(false);
  });

  it('skips locked objects', () => {
    store.getState().setObjectDepth(300, ['locked']);
    expect(obj('locked').depth).toBeUndefined();
    expect(store.getState().toasts.at(-1)?.message).toMatch(/unlocked/);
  });
});
