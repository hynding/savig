import { beforeEach, describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset, type ImageAsset } from '@savig/engine';
import { store } from './store';

const img = (id: string, w: number, h: number): ImageAsset => ({ id, kind: 'image', name: id, mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', width: w, height: h });

beforeEach(() => {
  const p = createProject({ width: 400, height: 300 });
  store.getState().setProject({
    ...p,
    assets: [
      createVectorAsset('rect', { id: 'shape' }),
      createSymbolAsset({ id: 'S', name: 'Star', objects: [createSceneObject('shape', { id: 'in' })] }),
      createSymbolAsset({ id: 'U', name: 'Unused' }),
      img('pic', 10, 20),
      img('pic2', 20, 40),
    ],
    objects: [createSceneObject('S', { id: 'inst' }), { ...createSceneObject('pic', { id: 'bmp' }), anchorX: 5, anchorY: 10 }],
  });
});

const present = () => store.getState().history.present;

describe('library management in the editor (roadmap 17)', () => {
  it('duplicates a symbol and creates a new one opened for editing, one undo step each', () => {
    const before = store.getState().history.past.length;
    const id = store.getState().duplicateSymbol('S')!;
    expect(present().assets.find((a) => a.id === id)).toMatchObject({ name: 'Star copy' });
    expect(store.getState().history.past.length).toBe(before + 1);
    const n = store.getState().newSymbol();
    expect(present().assets.find((a) => a.id === n)).toMatchObject({ kind: 'symbol', name: 'Symbol' });
    expect(store.getState().editPath.at(-1)).toBe(n);
  });

  it('deletes unused items in one step and says so', () => {
    expect(store.getState().deleteUnusedItems()).toBe(2); // U and pic2
    expect(present().assets.map((a) => a.id)).toEqual(['shape', 'S', 'pic']);
    expect(store.getState().deleteUnusedItems()).toBe(0);
    store.getState().undo();
    expect(present().assets).toHaveLength(5);
  });

  it('swaps, replaces and un-smooths bitmaps', () => {
    store.getState().swapBitmap('bmp', 'pic2');
    expect(present().objects.find((o) => o.id === 'bmp')).toMatchObject({ assetId: 'pic2', anchorX: 10, anchorY: 20 });
    store.getState().replaceBitmap('pic2', { dataUrl: 'data:image/gif;base64,AA==', mimeType: 'image/gif', width: 40, height: 80 });
    expect(present().assets.find((a) => a.id === 'pic2')).toMatchObject({ mimeType: 'image/gif', width: 40 });
    expect(present().objects.find((o) => o.id === 'bmp')).toMatchObject({ anchorX: 20, anchorY: 40 });
    store.getState().setBitmapSmoothing('pic2', false);
    expect(present().assets.find((a) => a.id === 'pic2')).toMatchObject({ smoothing: false });
    const steps = store.getState().history.past.length;
    store.getState().setBitmapSmoothing('pic2', false);
    expect(store.getState().history.past.length).toBe(steps);
  });
});
