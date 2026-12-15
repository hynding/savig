import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSceneObject, createTextAsset, setTextRunMeasurer, type TextAsset } from '@savig/engine';
import { store } from './store';

beforeEach(() => store.getState().newProject());
afterEach(() => setTextRunMeasurer(null));

function seed(over: Partial<TextAsset>) {
  const s = store.getState();
  const asset = { ...createTextAsset({ id: 'ta', content: 'aaa bbb ccc', fontSize: 10, fill: '#000' }), ...over };
  s.commit({ ...s.history.present, assets: [asset], objects: [createSceneObject('ta', { id: 'o', zOrder: 0 })] });
  s.selectObject('o');
}
const asset = () => store.getState().history.present.assets.find((a) => a.id === 'ta') as TextAsset;

describe('rich text line breaks bake on commit', () => {
  it('bakes breaks for a wrapped text with the registered measurer', () => {
    setTextRunMeasurer((t) => Array.from(t).length * 10); // 10 px per character
    seed({ width: 75 });
    expect(asset().breaks).toEqual([8]); // "aaa bbb" = 70 fits, "ccc" wraps
  });
  it('re-bakes when the content or width changes, in the same undo step', () => {
    seed({ width: 1000 });
    expect(asset().breaks).toEqual([]);
    const depth = store.getState().history.past.length;
    store.getState().setTextAssetFields({ width: 30 });
    expect(asset().breaks).toEqual([4, 8]);
    expect(store.getState().history.past.length).toBe(depth + 1);
  });
  it('leaves a plain text alone', () => {
    seed({});
    expect('breaks' in asset()).toBe(false);
  });
});
