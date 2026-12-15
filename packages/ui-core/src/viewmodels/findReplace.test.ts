import { describe, it, expect, beforeEach } from 'vitest';
import { store, DEFAULT_FIND_STATE } from '@savig/editor-state';
import type { Asset, SceneObject } from '@savig/engine';
import { findViewModel, findIntents } from './findReplace';

const obj = (id: string, assetId: string): SceneObject => ({
  id, name: id, assetId, zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {},
} as SceneObject);

beforeEach(() => {
  store.setState({ find: DEFAULT_FIND_STATE });
  store.getState().newProject();
  const assets: Asset[] = [
    { id: 'v', kind: 'vector', name: 'Box', shapeType: 'rect', style: { fill: '#ff0000', stroke: '#ff0000', strokeWidth: 1, strokeSwatch: 'sw' } },
    { id: 't', kind: 'text', name: 'T', content: 'red red', fontSize: 12, fill: '#000000' },
  ];
  store.getState().commit({ ...store.getState().history.present, assets, objects: [obj('box', 'v'), obj('label', 't')], swatches: [{ id: 'sw', name: 'Brand', color: '#ff0000', global: true }] });
});

describe('find view-model (roadmap 17 slice 5)', () => {
  it('is empty while closed and counts hits and matches when open', () => {
    const i = findIntents(store);
    i.setQuery({ find: 'red' });
    expect(findViewModel(store.getState()).rows).toEqual([]);
    store.getState().openFind();
    const vm = findViewModel(store.getState());
    expect(vm).toMatchObject({ open: true, hitCount: 1, matchCount: 2, position: 0, error: '', placeholder: 'Find text', canReplace: true });
    i.next();
    expect(findViewModel(store.getState()).position).toBe(1);
    expect(findViewModel(store.getState()).rows[0]).toMatchObject({ label: 'Text "red red"', detail: '2 matches', current: true, navigable: true });
  });

  it('lists swatch-linked colors as locked', () => {
    store.getState().openFind('color');
    findIntents(store).setQuery({ find: '#f00' });
    const vm = findViewModel(store.getState());
    expect(vm.rows.map((r) => [r.label, r.detail, r.locked])).toEqual([
      ['Fill of "box"', '#ff0000', false],
      ['Stroke of "box"', 'swatch Brand', true],
    ]);
    expect(vm.placeholder).toMatch(/color/);
  });

  it('shows pattern errors', () => {
    store.getState().openFind();
    findIntents(store).setQuery({ find: '[', regex: true });
    expect(findViewModel(store.getState()).error).toMatch(/invalid pattern/);
  });
});
