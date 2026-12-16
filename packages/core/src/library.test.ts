import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset, type ImageAsset, type Project } from '@savig/engine';
import { compileShort, decompileProject } from './dsl';
import { describeProject } from './describe';
import { deleteUnusedItems, duplicateSymbol, importLibraryFrom, listLibrary, newSymbol, replaceBitmap, setBitmapSmoothing, swapBitmap } from './library';

const RED = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
const GREEN_4X2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAD0lEQVR4nGNgOMGAQMgcAFFaBkEnhbDxAAAAAElFTkSuQmCC';
const img = (id: string, name: string): ImageAsset => ({ id, kind: 'image', name, mimeType: 'image/png', dataUrl: RED, width: 2, height: 2 });

function doc(): Project {
  const p = createProject();
  return {
    ...p,
    libraryFolders: [{ id: 'f', name: 'Props' }],
    assets: [createVectorAsset('rect', { id: 'sh' }), createSymbolAsset({ id: 'S', name: 'Star', objects: [createSceneObject('sh', { id: 'in' })] }), { ...img('a', 'Apple'), folderId: 'f' }, img('b', 'Berry')],
    objects: [createSceneObject('S', { id: 'inst' }), { ...createSceneObject('a', { id: 'pic' }), anchorX: 1, anchorY: 1 }],
  };
}

describe('library for agents (roadmap 17)', () => {
  it('lists items with uses, folders and filters', () => {
    expect(listLibrary(doc())).toEqual([
      { id: 'S', name: 'Star', kind: 'symbol', uses: 1, unused: false },
      { id: 'a', name: 'Apple', kind: 'image', uses: 1, unused: false, folder: 'Props' },
      { id: 'b', name: 'Berry', kind: 'image', uses: 0, unused: true },
    ]);
    expect(listLibrary(doc(), { unusedOnly: true }).map((r) => r.id)).toEqual(['b']);
    expect(listLibrary(doc(), { kind: 'image', sort: 'name', query: 'r' }).map((r) => r.id)).toEqual(['b']);
  });

  it('deletes unused items, duplicates and creates symbols', () => {
    const d = deleteUnusedItems(doc());
    expect(d.deleted).toEqual([{ id: 'b', name: 'Berry' }]);
    expect(() => deleteUnusedItems(doc(), ['a'])).toThrow(/^savig\/core: "Apple" is in use/);
    const dup = duplicateSymbol(doc(), 'S', { id: 'S2' });
    expect(dup.project.assets.find((x) => x.id === 'S2')).toMatchObject({ name: 'Star copy' });
    expect(() => duplicateSymbol(doc(), 'nope')).toThrow(/^savig\/core: no symbol/);
    expect(newSymbol(doc(), { folderId: 'f' }).project.assets.at(-1)).toMatchObject({ name: 'Symbol', folderId: 'f' });
  });

  it('replaces, un-smooths and swaps bitmaps', () => {
    let p = replaceBitmap(doc(), 'a', GREEN_4X2);
    expect(p.assets.find((x) => x.id === 'a')).toMatchObject({ name: 'Apple', width: 4, height: 2 });
    expect(p.objects.find((o) => o.id === 'pic')).toMatchObject({ anchorX: 2, anchorY: 1 });
    p = setBitmapSmoothing(p, 'a', false);
    expect(listLibrary(p).find((r) => r.id === 'a')?.smoothing).toBe(false);
    p = swapBitmap(p, ['pic'], 'b');
    expect(p.objects.find((o) => o.id === 'pic')).toMatchObject({ assetId: 'b', anchorX: 1, anchorY: 1 });
    expect(() => swapBitmap(p, ['inst'], 'b')).toThrow(/not a bitmap object/);
    expect(() => replaceBitmap(p, 'S', RED)).toThrow(/no bitmap/);
  });

  it('describe names unused items; the DSL carries image smoothing', () => {
    expect(describeProject(doc())).toContain('Unused library items (1): "Berry"');
    const p = compileShort({ objects: [{ type: 'image', src: RED, x: 0, y: 0, id: 'px', smoothing: false }] });
    expect(p.assets.find((a) => a.kind === 'image')).toMatchObject({ smoothing: false });
    expect(decompileProject(p).objects![0]).toMatchObject({ type: 'image', smoothing: false });
  });

  it('imports items from another document', () => {
    const r = importLibraryFrom(createProject(), doc(), ['S']);
    expect(r.project.assets.map((a) => a.id)).toEqual(['sh', 'S']);
    expect(() => importLibraryFrom(createProject(), doc(), ['zz'])).toThrow(/^savig\/core: no library item/);
  });
});
