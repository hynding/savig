import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset } from './project';
import { createEmptySymbol, importLibraryItems, libraryClosure, removeLibraryItems, deleteLibraryItems, duplicateSymbol, libraryUseCounts, replaceBitmap, setBitmapSmoothing, unusedLibraryItems } from './library';
import type { Asset, ImageAsset, Project } from './types';

const img = (id: string, w = 10, h = 10): ImageAsset => ({ id, kind: 'image', name: id, mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', width: w, height: h });

/** Root: an instance of A and a picture. A holds a shape and an instance of B. C (unused) holds
 *  pic2. D (unused) is empty. A sound plays; a data table is read by a driver. */
function doc(): Project {
  const shapeA = createVectorAsset('rect', { id: 'shapeA' });
  const shapeC = createVectorAsset('rect', { id: 'shapeC' });
  const B = createSymbolAsset({ id: 'B', name: 'B' });
  const A = createSymbolAsset({ id: 'A', name: 'A', objects: [createSceneObject('shapeA', { id: 's1' }), createSceneObject('B', { id: 'b1' })] });
  const C = createSymbolAsset({ id: 'C', name: 'C', objects: [createSceneObject('pic2', { id: 'p2' }), createSceneObject('shapeC', { id: 'sc' })] });
  const D = createSymbolAsset({ id: 'D', name: 'D' });
  const sound = { id: 'snd', kind: 'audio', name: 'snd', mimeType: 'audio/wav', duration: 1 } as unknown as Asset;
  const table = { id: 'tbl', kind: 'data', name: 'tbl', columns: ['v'], rows: [[1]] } as unknown as Asset;
  const unusedTable = { id: 'tbl2', kind: 'data', name: 'tbl2', columns: ['v'], rows: [[1]] } as unknown as Asset;
  const p = createProject();
  return {
    ...p,
    assets: [shapeA, shapeC, A, B, C, D, img('pic'), img('pic2'), sound, table, unusedTable],
    objects: [
      createSceneObject('A', { id: 'a1' }),
      { ...createSceneObject('pic', { id: 'pic1' }), drivers: { x: { source: { kind: 'data', assetId: 'tbl', column: 'v' } } } } as never,
      createSceneObject('pic', { id: 'pic1b' }),
    ],
    audioClips: [{ id: 'c1', assetId: 'snd', startTime: 0, inPoint: 0, outPoint: 1 } as never],
  };
}

describe('library management (roadmap 17)', () => {
  it('counts uses of every library item, inside symbols too', () => {
    const c = libraryUseCounts(doc());
    expect(Object.fromEntries(c)).toEqual({ A: 1, B: 1, C: 0, D: 0, pic: 2, pic2: 1, snd: 1, tbl: 1, tbl2: 0 });
  });

  it('unused = not reachable from the timeline, including items only unused symbols use', () => {
    expect(unusedLibraryItems(doc())).toEqual(['C', 'D', 'pic2', 'tbl2']);
  });

  it('deletes unused items with the shapes only they held, and refuses items in use', () => {
    const p = doc();
    const out = deleteLibraryItems(p, unusedLibraryItems(p));
    expect(out.assets.map((a) => a.id)).toEqual(['shapeA', 'A', 'B', 'pic', 'snd', 'tbl']);
    expect(unusedLibraryItems(out)).toEqual([]);
    expect(() => deleteLibraryItems(p, ['B'])).toThrow(/"B" is in use \(1 use\)/);
    expect(() => deleteLibraryItems(p, ['shapeA'])).toThrow(/not a library item/);
  });

  it('duplicates a symbol with its own shapes, sharing nested symbols and pictures', () => {
    const p = { ...doc(), libraryFolders: [{ id: 'f', name: 'F' }] };
    p.assets = p.assets.map((a) => (a.id === 'A' ? { ...a, folderId: 'f' } : a));
    const r = duplicateSymbol(p, 'A', { id: 'A2' });
    const copy = r.project.assets.find((a) => a.id === 'A2');
    expect(copy).toMatchObject({ name: 'A copy', folderId: 'f' });
    const objs = (copy as { objects: { id: string; assetId: string }[] }).objects;
    expect(objs[1].assetId).toBe('B');
    expect(objs[0].assetId).not.toBe('shapeA');
    expect(r.project.assets.find((a) => a.id === objs[0].assetId)?.kind).toBe('vector');
    expect(r.project.assets.indexOf(copy!)).toBe(r.project.assets.findIndex((a) => a.id === 'A') + 1);
    expect(duplicateSymbol(r.project, 'A').project.assets.some((a) => a.name === 'A copy 2')).toBe(true);
    expect(() => duplicateSymbol(p, 'pic')).toThrow(/no symbol/);
  });

  it('creates empty symbols with unique names', () => {
    let r = createEmptySymbol(createProject());
    expect(r.project.assets[0]).toMatchObject({ kind: 'symbol', name: 'Symbol', objects: [] });
    r = createEmptySymbol(r.project);
    expect(r.project.assets[1].name).toBe('Symbol 2');
    expect(() => createEmptySymbol(r.project, { folderId: 'nope' })).toThrow(/folder/);
  });

  it('replaces a bitmap in place and keeps pixel pivots in place', () => {
    const p = doc();
    p.objects = p.objects.map((o) => (o.id === 'pic1' ? { ...o, anchorX: 5, anchorY: 5 } : o.id === 'pic1b' ? { ...o, anchorMode: 'fraction', anchorX: 0.5, anchorY: 0.5 } : o));
    const out = replaceBitmap(p, 'pic', { dataUrl: 'data:image/jpeg;base64,BB==', mimeType: 'image/jpeg', width: 20, height: 40 });
    expect(out.assets.find((a) => a.id === 'pic')).toMatchObject({ id: 'pic', name: 'pic', width: 20, height: 40, mimeType: 'image/jpeg' });
    expect(out.objects.find((o) => o.id === 'pic1')).toMatchObject({ anchorX: 10, anchorY: 20 });
    expect(out.objects.find((o) => o.id === 'pic1b')).toMatchObject({ anchorX: 0.5, anchorY: 0.5 });
    expect(() => replaceBitmap(p, 'A', { dataUrl: '', mimeType: 'image/png', width: 1, height: 1 })).toThrow(/no bitmap/);
  });

  it('turns smoothing off and back on (absent = smoothed)', () => {
    const p = doc();
    const off = setBitmapSmoothing(p, 'pic', false);
    expect(off.assets.find((a) => a.id === 'pic')).toMatchObject({ smoothing: false });
    expect(setBitmapSmoothing(off, 'pic', false)).toBe(off);
    expect('smoothing' in setBitmapSmoothing(off, 'pic', true).assets.find((a) => a.id === 'pic')!).toBe(false);
    expect(setBitmapSmoothing(p, 'pic', true)).toBe(p);
  });
});

describe('libraries across documents (roadmap 17)', () => {
  it('the closure of a symbol holds what it needs', () => {
    expect(libraryClosure(doc(), ['A'])).toEqual(['shapeA', 'A', 'B']);
    expect(libraryClosure(doc(), ['C', 'snd'])).toEqual(['shapeC', 'C', 'pic2', 'snd']);
  });

  it('imports items with what they need, keeping free ids and names', () => {
    const r = importLibraryItems(createProject(), doc(), ['A', 'snd']);
    expect(r.project.assets.map((a) => a.id)).toEqual(['shapeA', 'A', 'B', 'snd']);
    expect(r.imported).toEqual(['A', 'snd']);
    expect(r.reused).toEqual([]);
  });

  it('reuses identical assets, renames clashing ids and names, files the asked-for items', () => {
    const src = doc();
    const target = { ...createProject(), libraryFolders: [{ id: 'f', name: 'F' }], assets: [src.assets.find((a) => a.id === 'B')!, { ...img('A'), name: 'A' }] };
    const r = importLibraryItems(target, src, ['A'], { folderId: 'f' });
    expect(r.reused).toEqual(['B']);
    const newA = r.project.assets.find((a) => a.id === r.idMap.get('A'))!;
    expect(r.idMap.get('A')).not.toBe('A');
    expect(newA).toMatchObject({ kind: 'symbol', name: 'A 2', folderId: 'f' });
    expect((newA as { objects: { assetId: string }[] }).objects.map((o) => o.assetId)).toEqual(['shapeA', 'B']);
    expect(() => importLibraryItems(target, src, ['shapeA'])).toThrow(/not a library item/);
    expect(() => importLibraryItems(target, src, ['A'], { folderId: 'x' })).toThrow(/folder/);
  });

  it('removes items another item does not use', () => {
    const lib = importLibraryItems(createProject(), doc(), ['A']).project;
    expect(() => removeLibraryItems(lib, ['B'])).toThrow(/used by another item/);
    expect(removeLibraryItems(lib, ['A']).assets.map((a) => a.id)).toEqual(['B']);
    expect(removeLibraryItems(lib, ['A', 'B']).assets).toEqual([]);
  });
});
