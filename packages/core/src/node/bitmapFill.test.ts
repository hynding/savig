// Roadmap 18: bitmap fills render the same through renderDocument -> resvg (Node rasters).
import { describe, it, expect } from 'vitest';
import { createProject, setBitmapFill } from '@savig/engine';
import { addRect } from '../build';
import { renderFrameRgba, renderFrameSvg } from './render';
import { encodePng } from './spriteSheet';

const pngOf = (w: number, h: number, rgba: number[]) => `data:image/png;base64,${Buffer.from(encodePng(w, h, new Uint8Array(rgba))).toString('base64')}`;
// 2×2 checker: red blue / blue red.
const CHECK = pngOf(2, 2, [255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255]);
const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));

function doc(fill?: { scale?: number; x?: number }) {
  let p = createProject({ width: 40, height: 40 });
  p.assets.push({ id: 'img', kind: 'image', name: 'Check', mimeType: 'image/png', dataUrl: CHECK, width: 20, height: 20, smoothing: false });
  const r = addRect(p, { x: 0, y: 0, width: 40, height: 40, id: 'box', style: { fill: '#00ff00', stroke: 'none', strokeWidth: 0 } });
  p = r.project;
  const assetId = p.objects.find((o) => o.id === 'box')!.assetId;
  return fill ? setBitmapFill(p, assetId, { imageId: 'img', ...fill }) : p;
}

describe('bitmap fills in the raster', () => {
  it('tiles the picture across the shape', () => {
    const img = renderFrameRgba(doc({}), 0);
    expect(px(img, 5, 5)).toEqual([255, 0, 0]);
    expect(px(img, 15, 5)).toEqual([0, 0, 255]);
    expect(px(img, 25, 5)).toEqual([255, 0, 0]);
    expect(px(img, 35, 35)).toEqual([255, 0, 0]);
    expect(px(img, 25, 35)).toEqual([0, 0, 255]);
  });

  it('scale and offset move the tiles', () => {
    const big = renderFrameRgba(doc({ scale: 2 }), 0);
    expect(px(big, 15, 5)).toEqual([255, 0, 0]);
    expect(px(big, 25, 5)).toEqual([0, 0, 255]);
    const moved = renderFrameRgba(doc({ x: 10 }), 0);
    expect(px(moved, 5, 5)).toEqual([0, 0, 255]);
    expect(px(moved, 15, 5)).toEqual([255, 0, 0]);
  });

  it('no bitmap fill renders the plain fill', () => {
    expect(px(renderFrameRgba(doc(), 0), 5, 5)).toEqual([0, 255, 0]);
    expect(renderFrameSvg(doc(), 0)).not.toContain('<pattern');
  });
});
