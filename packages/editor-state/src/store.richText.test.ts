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

describe('typing and styling text', () => {
  it('styles the selected characters while typing, else the whole block', () => {
    seed({ content: 'Hello world' });
    const s = store.getState();
    s.applyTextStyle({ bold: true });
    expect(asset().bold).toBe(true);
    s.applyTextStyle({ bold: false });
    expect('bold' in asset()).toBe(false);
    s.beginTextEdit('o');
    expect(store.getState().textEdit).toEqual({ objectId: 'o', start: 0, end: 11 });
    s.setTextEditSelection(6, 11);
    s.applyTextStyle({ italic: true, fill: '#ff0000' });
    expect(asset().styles).toEqual([{ start: 6, end: 11, italic: true, fill: '#ff0000' }]);
    s.setTextContent('Hello big world');
    expect(asset().styles).toEqual([{ start: 10, end: 15, italic: true, fill: '#ff0000' }]);
    s.endTextEdit();
    expect(store.getState().textEdit).toBeNull();
  });
  it('refuses a locked text', () => {
    seed({});
    const s = store.getState();
    s.commit({ ...s.history.present, objects: s.history.present.objects.map((o) => ({ ...o, locked: true })) });
    s.beginTextEdit('o');
    expect(store.getState().textEdit).toBeNull();
  });
});
