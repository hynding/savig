import { describe, it, expect } from 'vitest';
import { bitmapFillToSvg, bitmapFillTransform, isBitmapFill, resolveBitmapFill, setBitmapFill } from './bitmapFill';
import { deleteLibraryItems, importLibraryItems, libraryClosure, libraryUseCounts, unusedLibraryItems } from './library';
import { createProject, createSceneObject, createVectorAsset, createSymbolAsset } from './project';
import type { ImageAsset, Project } from './types';

const img: ImageAsset = { id: 'img', kind: 'image', name: 'Pic', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', width: 8, height: 6 };

function doc(): Project {
  const p = createProject();
  const v = createVectorAsset('rect', { id: 'v', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } });
  return { ...p, assets: [img, v], objects: [createSceneObject('v', { id: 'o' })] };
}

describe('bitmap fills', () => {
  it('validates', () => {
    expect(isBitmapFill({ imageId: 'img' })).toBe(true);
    expect(isBitmapFill({ imageId: 'img', scale: 0 })).toBe(false);
    expect(isBitmapFill({ imageId: 'img', x: Number.NaN })).toBe(false);
    expect(isBitmapFill({ imageId: '' })).toBe(false);
    expect(isBitmapFill(null)).toBe(false);
  });

  it('writes a userSpaceOnUse pattern with an optional transform', () => {
    expect(bitmapFillTransform({ imageId: 'img' })).toBe('');
    expect(bitmapFillTransform({ imageId: 'img', x: 2, y: 3, rotation: 45, scale: 0.5 })).toBe('translate(2 3) rotate(45) scale(0.5)');
    const svg = bitmapFillToSvg('p1', { imageId: 'img', scale: 2 }, { ...img, smoothing: false });
    expect(svg).toBe('<pattern id="p1" patternUnits="userSpaceOnUse" width="8" height="6" patternTransform="scale(2)"><image href="data:image/png;base64,AA==" width="8" height="6" preserveAspectRatio="none" image-rendering="pixelated"/></pattern>');
  });

  it('set and clear; refuses a missing picture or bad numbers; omits defaults', () => {
    const p = setBitmapFill(doc(), 'v', { imageId: 'img', x: 0, scale: 1, rotation: 10 });
    const v = p.assets.find((a) => a.id === 'v')!;
    expect(v.kind === 'vector' && v.style.fillBitmap).toEqual({ imageId: 'img', rotation: 10 });
    expect(resolveBitmapFill(v, p.assets)?.image.id).toBe('img');
    expect(resolveBitmapFill(v, [])).toBeNull();
    const cleared = setBitmapFill(p, 'v', null).assets.find((a) => a.id === 'v')!;
    expect(cleared.kind === 'vector' && 'fillBitmap' in cleared.style).toBe(false);
    expect(() => setBitmapFill(doc(), 'v', { imageId: 'nope' })).toThrow(/no bitmap/);
    expect(() => setBitmapFill(doc(), 'v', { imageId: 'img', scale: 1000 })).toThrow(/bad bitmap fill/);
    expect(() => setBitmapFill(doc(), 'img', null)).toThrow(/no shape/);
  });

  it('counts as a use of the picture in the library', () => {
    const plain = doc();
    expect(libraryUseCounts(plain).get('img')).toBe(0);
    expect(unusedLibraryItems(plain)).toEqual(['img']);
    const filled = setBitmapFill(plain, 'v', { imageId: 'img' });
    expect(libraryUseCounts(filled).get('img')).toBe(1);
    expect(unusedLibraryItems(filled)).toEqual([]);
    expect(() => deleteLibraryItems(filled, ['img'])).toThrow(/in use/);
  });

  it('a symbol carries its fill picture to another document', () => {
    const sym = createSymbolAsset({ id: 'sym', name: 'Tile', objects: [createSceneObject('v', { id: 'in' })] });
    const src = setBitmapFill({ ...doc(), objects: [], assets: [img, (doc().assets[1]), sym] }, 'v', { imageId: 'img' });
    expect(libraryClosure(src, ['sym'])).toEqual(['img', 'v', 'sym']);
    const target = { ...createProject(), assets: [{ ...img, dataUrl: 'data:image/png;base64,BB==' }] };
    const r = importLibraryItems(target, src, ['sym']);
    const newImg = r.idMap.get('img')!;
    expect(newImg).not.toBe('img');
    const v = r.project.assets.find((a) => a.id === r.idMap.get('v'))!;
    expect(v.kind === 'vector' && v.style.fillBitmap?.imageId).toBe(newImg);
  });
});
