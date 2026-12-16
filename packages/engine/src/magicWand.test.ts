import { describe, it, expect } from 'vitest';
import { wandRegion, type RasterImage } from './geom/trace';
import { applyMagicWand, pointToObjectLocal, wandPixelAt } from './magicWand';
import { createSceneObject } from './project';
import type { ImageAsset, SceneObject } from './types';

/** 10×10: red everywhere, a 4×4 blue square at (2,2), another blue pixel block at (8,8) 2×2. */
function picture(): RasterImage {
  const W = 10, H = 10;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const blue = (x >= 2 && x < 6 && y >= 2 && y < 6) || (x >= 8 && y >= 8);
    data.set(blue ? [0, 0, 250, 255] : [250, 0, 0, 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data };
}
const box = (r: { path: { nodes: { anchor: { x: number; y: number } }[] } }) => {
  const xs = r.path.nodes.map((n) => n.anchor.x), ys = r.path.nodes.map((n) => n.anchor.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

describe('wandRegion', () => {
  it('takes the contiguous region of similar color', () => {
    const r = wandRegion(picture(), 3, 3, { curveFit: 'pixels' })!;
    expect(r.area).toBe(16);
    expect(r.color).toBe('#0000fa');
    expect(box(r)).toEqual([2, 2, 6, 6]);
    expect(r.rings).toHaveLength(0);
  });
  it('non-contiguous takes every match; the red region has a hole', () => {
    expect(wandRegion(picture(), 3, 3, { contiguous: false })!.area).toBe(20);
    const red = wandRegion(picture(), 0, 0, { curveFit: 'pixels' })!;
    expect(red.area).toBe(80);
    expect(red.rings.length).toBeGreaterThanOrEqual(1);
  });
  it('tolerance widens the match; pixel size scales the outline; off-picture is null', () => {
    expect(wandRegion(picture(), 0, 0, { tolerance: 100 })!.area).toBe(100);
    expect(box(wandRegion(picture(), 3, 3, { curveFit: 'pixels', pixelSize: 2 })!)).toEqual([4, 4, 12, 12]);
    expect(wandRegion(picture(), 10, 0)).toBeNull();
  });
});

const img: ImageAsset = { id: 'img', kind: 'image', name: 'Pic', mimeType: 'image/png', dataUrl: 'data:,', width: 10, height: 10 };

describe('applyMagicWand', () => {
  const photo: SceneObject = { ...createSceneObject('img', { id: 'p', name: 'Photo', anchorX: 0.5, anchorY: 0.5 }), anchorMode: 'fraction', zOrder: 0, base: { x: 100, y: 50, scaleX: 2, scaleY: 2, rotation: 90, opacity: 1 } };
  const top: SceneObject = { ...createSceneObject('img', { id: 't' }), zOrder: 1 };

  it('maps Stage points into the picture through its transform', () => {
    // anchor (5,5) local sits at base + anchor = (105, 55); local (6,5) is 1px right -> scaled 2, turned 90° -> (105, 57).
    const q = pointToObjectLocal([photo], photo, 5, 5, { x: 105, y: 57 }, 0)!;
    expect(q.x).toBeCloseTo(6);
    expect(q.y).toBeCloseTo(5);
    expect(wandPixelAt([photo], [img], 'p', { x: 105, y: 57 }, 0)).not.toBeNull();
    expect(wandPixelAt([photo], [img], 'p', { x: 0, y: 0 }, 0)).toBeNull();
  });

  it('adds a picture-filled cutout just above the picture with its transform', () => {
    const region = wandRegion(picture(), 3, 3)!;
    const r = applyMagicWand([photo, top], [img], 'p', region, { id: 'cut', assetId: 'cutA' });
    if ('refused' in r) throw new Error(r.refused);
    const cut = r.objects.find((o) => o.id === 'cut')!;
    expect(r.objects.map((o) => o.id)).toEqual(['p', 'cut', 't']);
    expect(cut).toMatchObject({ zOrder: 1, anchorX: 5, anchorY: 5, base: photo.base, name: 'Photo cutout' });
    expect(r.objects.find((o) => o.id === 't')!.zOrder).toBe(2);
    const a = r.assets.find((x) => x.id === 'cutA')!;
    expect(a.kind === 'vector' && a.style.fillBitmap).toEqual({ imageId: 'img' });
    const colored = applyMagicWand([photo], [img], 'p', region, { id: 'c2', assetId: 'c2a', fill: 'color' });
    const ca = 'refused' in colored ? null : colored.assets.find((x) => x.id === 'c2a')!;
    expect(ca?.kind === 'vector' && ca.style).toMatchObject({ fill: '#0000fa' });
    expect(ca?.kind === 'vector' && ca.style.fillBitmap).toBeUndefined();
  });

  it('refuses non-pictures, locked pictures and empty regions', () => {
    expect(applyMagicWand([top], [img], 'nope', null, { id: 'x', assetId: 'y' })).toEqual({ refused: 'not-an-image' });
    expect(applyMagicWand([{ ...top, locked: true }], [img], 't', wandRegion(picture(), 0, 0), { id: 'x', assetId: 'y' })).toEqual({ refused: 'locked' });
    expect(applyMagicWand([top], [img], 't', null, { id: 'x', assetId: 'y' })).toEqual({ refused: 'empty' });
  });
});
