import { describe, it, expect, beforeEach } from 'vitest';
import { store } from '@savig/editor-state';
import { ROOT_SCENE_ID, type Asset, type SceneObject } from '@savig/engine';
import { outlineIntents, outlineViewModel } from './outline';

const obj = (id: string, assetId: string, extra: Partial<SceneObject> = {}): SceneObject => ({
  id, name: id, assetId, zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {}, ...extra,
} as SceneObject);

beforeEach(() => {
  store.setState({ outline: { open: false, filter: '', hidden: [] } });
  store.getState().newProject();
  const assets: Asset[] = [
    { id: 'v', kind: 'vector', name: 'V', shapeType: 'rect', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } },
    { id: 't', kind: 'text', name: 'T', content: 'Score', fontSize: 12, fill: '#000' },
    { id: 'sym', kind: 'symbol', name: 'Bird', objects: [obj('wing', 'v')] } as unknown as Asset,
  ];
  store.getState().commit({ ...store.getState().history.present, assets, objects: [obj('box', 'v', { zOrder: 2 }), obj('label', 't', { zOrder: 1 }), obj('bird', 'sym')] });
});

const names = () => outlineViewModel(store.getState()).rows.map((r) => `${'.'.repeat(r.depth)}${r.name}`);

describe('outline view-model (roadmap 17 slice 6)', () => {
  it('lists nothing while closed, the whole tree when open', () => {
    expect(outlineViewModel(store.getState()).rows).toEqual([]);
    outlineIntents(store).toggleOpen();
    expect(names()).toEqual(['Scene 1', '.box', '.label', '.bird', '..wing']);
  });

  it('filters by text (keeping ancestors) and by kind', () => {
    const i = outlineIntents(store);
    i.toggleOpen();
    i.setFilter('wing');
    expect(names()).toEqual(['Scene 1', '.bird', '..wing']);
    expect(outlineViewModel(store.getState()).rows.map((r) => r.match)).toEqual([false, false, true]);
    i.setFilter('score'); // matches the text's content
    expect(names()).toEqual(['Scene 1', '.label']);
    i.setFilter('');
    i.toggleCategory('shapes');
    expect(names()).toEqual(['Scene 1', '.label', '.bird']);
    expect(outlineViewModel(store.getState()).categories.find((c) => c.id === 'shapes')?.shown).toBe(false);
  });

  it('go enters the symbol and selects; rename renames there', () => {
    const i = outlineIntents(store);
    i.toggleOpen();
    const wing = outlineViewModel(store.getState()).rows.find((r) => r.name === 'wing')!;
    expect(wing).toMatchObject({ sceneId: ROOT_SCENE_ID, path: ['sym'], selected: false });
    i.go(wing);
    expect(store.getState().editPath).toEqual(['sym']);
    expect(outlineViewModel(store.getState()).rows.find((r) => r.name === 'wing')?.selected).toBe(true);
    store.getState().exitToDepth(0);
    i.rename(wing, 'Left wing');
    const sym = store.getState().history.present.assets.find((a) => a.id === 'sym') as { objects: SceneObject[] };
    expect(sym.objects[0].name).toBe('Left wing');
    const scene = outlineViewModel(store.getState()).rows[0];
    expect(scene.renamable).toBe(false);
  });
});
