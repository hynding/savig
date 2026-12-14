import { describe, it, expect, beforeEach } from 'vitest';
import { createGroupObject, createProject, createSceneObject, createVectorAsset } from '@savig/engine';
import { store } from '@savig/editor-state';
import { cameraDepthVM } from './cameraDepth';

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

beforeEach(() => store.getState().setProject(doc()));

describe('cameraDepthVM (roadmap 16)', () => {
  it('the view-model shows inherited depth and the pan speed', () => {
    store.getState().setObjectDepth(1000, ['g']);
    const vm = cameraDepthVM(store.getState(), 'a')!;
    expect(vm).toMatchObject({ depth: null, attached: false, inherited: 'Depth 1000 from Sky', panPercent: 50, hasCamera: false });
    store.getState().setAttachToCamera(true, ['g']);
    expect(cameraDepthVM(store.getState(), 'a')).toMatchObject({ inherited: 'Attached to camera via Sky', panPercent: null });
    store.getState().addCamera();
    expect(cameraDepthVM(store.getState(), 'b')).toMatchObject({ depth: null, inherited: null, panPercent: 100, hasCamera: true });
  });

  it('is null inside a symbol', () => {
    store.getState().selectObjects(['b']);
    store.getState().createSymbol();
    const sym = store.getState().history.present.assets.find((a) => a.kind === 'symbol') as { id: string; objects: { id: string }[] };
    store.getState().enterSymbol(sym.id);
    const inner = sym.objects[0].id;
    expect(cameraDepthVM(store.getState(), inner)).toBeNull();
  });
});
