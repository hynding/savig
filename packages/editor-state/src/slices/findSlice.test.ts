import { describe, it, expect, beforeEach } from 'vitest';
import { store } from '../store';
import type { Asset, SceneObject, TextAsset } from '@savig/engine';
import { selectFindResults } from './findSlice';
import { DEFAULT_FIND_STATE } from '../store-internals';

const text = (id: string, content: string): TextAsset => ({ id, kind: 'text', name: id, content, fontSize: 12, fill: '#333333' });
const obj = (id: string, assetId: string): SceneObject => ({
  id, name: id, assetId, zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {},
} as SceneObject);
const present = () => store.getState().history.present;
const content = (id: string) => (present().assets.find((a) => a.id === id) as TextAsset).content;

beforeEach(() => {
  store.setState({ find: DEFAULT_FIND_STATE });
  store.getState().newProject();
  const sym = { id: 'sym', kind: 'symbol', name: 'Card', objects: [obj('inner', 'tb')] } as unknown as Asset;
  store.getState().commit({ ...present(), assets: [text('ta', 'cat and cat'), text('tb', 'a cat'), sym], objects: [obj('one', 'ta'), obj('card', 'sym')] });
});

describe('find slice (roadmap 17 slice 5)', () => {
  it('opens with a focus request and keeps the query', () => {
    const s = store.getState();
    s.openFind();
    s.setFindQuery({ find: 'cat' });
    s.closeFind();
    s.openFind('name');
    expect(store.getState().find).toMatchObject({ open: true, focusRequest: 2, query: { kind: 'name', find: 'cat' } });
  });

  it('find next walks hits, entering symbols and selecting objects', () => {
    const s = store.getState();
    s.openFind();
    s.setFindQuery({ find: 'cat' });
    expect(selectFindResults(store.getState()).hits.map((h) => h.id)).toEqual(['text:ta', 'text:tb']);
    s.findNext();
    expect(store.getState().selectedObjectId).toBe('one');
    expect(store.getState().editPath).toEqual([]);
    s.findNext();
    expect(store.getState().editPath).toEqual(['sym']);
    expect(store.getState().selectedObjectId).toBe('inner');
    s.findNext();
    expect(store.getState().editPath).toEqual([]);
    expect(store.getState().selectedObjectId).toBe('one');
    s.findNext(-1);
    expect(store.getState().selectedObjectId).toBe('inner');
  });

  it('replace changes the current hit only; replace all is one undo step', () => {
    const s = store.getState();
    s.openFind();
    s.setFindQuery({ find: 'cat' });
    s.setFindReplacement('dog');
    s.replaceCurrent(); // first press goes to the first hit
    expect(content('ta')).toBe('cat and cat');
    s.replaceCurrent();
    expect(content('ta')).toBe('dog and dog');
    expect(content('tb')).toBe('a cat');
    s.undo();
    expect(store.getState().replaceAll()).toBe(2);
    expect(content('ta')).toBe('dog and dog');
    expect(content('tb')).toBe('a dog');
    store.getState().undo();
    expect(content('ta')).toBe('cat and cat');
    expect(content('tb')).toBe('a cat');
  });

  it('reports a bad pattern instead of throwing', () => {
    const s = store.getState();
    s.setFindQuery({ find: '(', regex: true });
    expect(selectFindResults(store.getState()).error).toMatch(/invalid pattern/);
    expect(store.getState().replaceAll()).toBe(0);
  });
});
