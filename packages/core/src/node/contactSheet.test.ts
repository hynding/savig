import { describe, it, expect, afterEach } from 'vitest';
import { compileShort } from '../dsl';
import { isolateScene } from '../scenes';
import { renderFramePng, renderFrameRgba } from './render';
import { contactSheetTimes, renderContactSheet } from './contactSheet';
import { cssEscape } from '@savig/runtime/frame';

const pngSize = (png: Uint8Array) => {
  const v = new DataView(png.buffer, png.byteOffset);
  return [v.getUint32(16), v.getUint32(20)];
};

const twoScenes = () =>
  compileShort({
    meta: { width: 100, height: 50, fps: 10 },
    scenes: [
      { name: 'Red', duration: 1, objects: [{ type: 'rect', x: 0, y: 0, width: 100, height: 50, style: { fill: '#ff0000', stroke: 'none' } }] },
      { name: 'Blue', duration: 2, objects: [{ type: 'rect', x: 0, y: 0, width: 100, height: 50, style: { fill: '#0000ff', stroke: 'none' } }] },
    ],
  });

const centrePixel = (rgba: { width: number; height: number; pixels: Uint8Array }) => {
  const i = (Math.floor(rgba.height / 2) * rgba.width + Math.floor(rgba.width / 2)) * 4;
  return [...rgba.pixels.subarray(i, i + 3)];
};

describe('headless previews (roadmap 15 slice 3)', () => {
  const saved = (globalThis as { CSS?: unknown }).CSS;
  afterEach(() => {
    if (saved === undefined) delete (globalThis as { CSS?: unknown }).CSS;
    else (globalThis as { CSS?: unknown }).CSS = saved;
  });

  it('renders a multi-scene project where the platform has no CSS global (bare Node)', () => {
    delete (globalThis as { CSS?: unknown }).CSS;
    const p = twoScenes();
    expect(centrePixel(renderFrameRgba(p, 0.5))).toEqual([255, 0, 0]);
    expect(centrePixel(renderFrameRgba(p, 1.5))).toEqual([0, 0, 255]);
  });

  it('cssEscape matches CSS.escape without the platform helper', () => {
    delete (globalThis as { CSS?: unknown }).CSS;
    expect(cssEscape('abc-1_x')).toBe('abc-1_x');
    expect(cssEscape('1a')).toBe('\\31 a');
    expect(cssEscape('-')).toBe('\\-');
    expect(cssEscape('-2')).toBe('-\\32 ');
    expect(cssEscape('a b"c')).toBe('a\\ b\\"c');
    expect(cssEscape('é')).toBe('é');
    expect(cssEscape('\0')).toBe('�');
  });

  it('isolateScene plays one scene from its own start', () => {
    const p = twoScenes();
    const blue = isolateScene(p, 1);
    expect(blue.scenes!.map((s) => s.name)).toEqual(['Blue']);
    expect(centrePixel(renderFrameRgba(blue, 0))).toEqual([0, 0, 255]);
    expect(isolateScene(p, p.scenes![0].id).scenes![0].name).toBe('Red');
    expect(() => isolateScene(p, 5)).toThrow(/no scene at index 5 \(scenes: 0: .* "Red", 1: .* "Blue"\)/);
    expect(() => isolateScene(compileShort({ objects: [] }), 0)).toThrow(/one scene/);
  });

  it('region zooms the output onto part of the artboard', () => {
    const p = compileShort({
      meta: { width: 100, height: 100 },
      objects: [{ type: 'rect', x: 50, y: 50, width: 50, height: 50, style: { fill: '#00ff00', stroke: 'none' } }],
    });
    const zoomed = renderFrameRgba(p, 0, { width: 40, region: { x: 50, y: 50, width: 50, height: 50 } });
    expect([zoomed.width, zoomed.height]).toEqual([40, 40]);
    expect(centrePixel(zoomed)).toEqual([0, 255, 0]);
    expect(() => renderFramePng(p, 0, { region: { x: 0, y: 0, width: 0, height: 10 } })).toThrow(/positive width/);
  });

  it('contactSheetTimes spans the first frame to the last, on whole frames', () => {
    const p = twoScenes(); // 3 s at 10 fps
    expect(contactSheetTimes(p, 3)).toEqual([0, 1.5, 2.9]);
    expect(contactSheetTimes(p, 1)).toEqual([0]);
    expect(contactSheetTimes(p, 500)).toHaveLength(48);
  });

  it('renderContactSheet lays out labeled cells', () => {
    const sheet = renderContactSheet(twoScenes(), { count: 5, cellWidth: 100 });
    expect([sheet.columns, sheet.rows]).toEqual([3, 2]);
    expect(pngSize(sheet.png)).toEqual([sheet.width, sheet.height]);
    expect(sheet.width).toBe(3 * 100 + 4 * 8);
    const exact = renderContactSheet(twoScenes(), { times: [0.2, 1.2], columns: 1, cellWidth: 60 });
    expect([exact.columns, exact.rows, exact.times]).toEqual([1, 2, [0.2, 1.2]]);
    expect(() => renderContactSheet(twoScenes(), { times: [] })).toThrow(/at least one/);
    expect(() => renderContactSheet(twoScenes(), { times: [-1] })).toThrow(/>= 0/);
  });
});
