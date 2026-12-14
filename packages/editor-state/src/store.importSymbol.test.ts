// Lottie import into the open document (roadmap 16 slice 3): the store verb that adds an
// imported symbol and places it in one undo step.
import { beforeEach, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset } from '@savig/engine';
import { store } from './store';

const st = () => store.getState();

beforeEach(() => st().setProject(createProject({ width: 400, height: 300 })));

function imported() {
  const asset = createVectorAsset('rect', { id: 'lottie-vector-1' });
  const symbol = createSymbolAsset({
    id: 'lottie-symbol', name: 'Box anim', width: 200, height: 100, duration: 1.5,
    objects: [createSceneObject(asset.id, { id: 'lottie-shape-1' })],
  });
  return { symbol, assets: [asset] };
}

it('adds the symbol and its assets and centres one instance on the artboard, undone in one step', () => {
  const { symbol, assets } = imported();
  st().importSymbol(symbol, assets);
  const p = st().history.present;
  expect(p.assets.map((a) => a.id)).toEqual(['lottie-vector-1', 'lottie-symbol']);
  const inst = p.objects.find((o) => o.assetId === 'lottie-symbol')!;
  expect(inst).toMatchObject({ name: 'Box anim', anchorX: 100, anchorY: 50 });
  expect(inst.base).toMatchObject({ x: 100, y: 100 });
  expect(st().selectedObjectId).toBe(inst.id);
  expect(st().historyLabels.present).toBe('Import Lottie');
  st().undo();
  expect(st().history.present.assets).toHaveLength(0);
  expect(st().history.present.objects).toHaveLength(0);
});

it('centres the instance on a given point (a Stage drop)', () => {
  const { symbol, assets } = imported();
  st().importSymbol(symbol, assets, { x: 50, y: 60 });
  const inst = st().history.present.objects[0];
  expect(inst.base).toMatchObject({ x: -50, y: 10 });
});

it('refuses a symbol whose id the library already has', () => {
  const { symbol, assets } = imported();
  st().importSymbol(symbol, assets);
  st().importSymbol(symbol, assets);
  expect(st().history.present.objects).toHaveLength(1);
  expect(st().toasts.at(-1)?.message).toMatch(/already has/);
});
