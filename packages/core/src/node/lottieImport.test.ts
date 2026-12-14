// Lottie import (roadmap 16, spec 2026-12-14-lottie-import): round trips. A Savig project is
// exported to Lottie and imported back; the re-imported project must raster the same as the
// original. The export writes every convention the import reads (layer transforms with skew,
// stroke-over-fill order, even-odd holes, gradients in user space, trims, dashes), so a mismatch
// in either direction shows up as pixels.
import { describe, expect, it } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { createGroupObject, createProject, createSceneObject, createVectorAsset, type Project } from '@savig/engine';
import { exportLottie, importLottie } from '@savig/services';
import { compileShort } from '../dsl';
import { renderFrameRgba } from './render';

function diffRatio(a: Project, b: Project, t: number): number {
  const want = renderFrameRgba(a, t);
  const got = renderFrameRgba(b, t);
  let bad = 0;
  for (let i = 0; i < want.pixels.length; i += 4) {
    if (Math.abs(want.pixels[i] - got.pixels[i]) > 48 || Math.abs(want.pixels[i + 1] - got.pixels[i + 1]) > 48 || Math.abs(want.pixels[i + 2] - got.pixels[i + 2]) > 48) bad++;
  }
  return bad / (want.pixels.length / 4);
}

function roundTrip(p: Project): { project: Project; warnings: string[] } {
  const json = JSON.stringify(exportLottie(p).animation);
  return importLottie(json);
}

const base = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };

describe('importLottie round trip (export, import, raster both)', () => {
  it('animated fill + stroke rects, an ellipse, a colour track and a blend', () => {
    const p = compileShort({
      meta: { width: 200, height: 120, fps: 10, duration: 2 },
      objects: [
        { type: 'rect', id: 'bg', x: 0, y: 0, width: 200, height: 120, fill: '#eeeeff' },
        {
          type: 'rect', id: 'r', x: 20, y: 20, width: 60, height: 40, fill: '#ff0000', stroke: '#000000', strokeWidth: 4, cornerRadius: 8,
          animate: { x: [{ t: 0, value: 20 }, { t: 2, value: 120 }], rotation: [{ t: 0, value: 0 }, { t: 2, value: 270, easing: 'easeInOut' }] },
        },
        { type: 'ellipse', id: 'e', x: 100, y: 60, width: 50, height: 30, fill: '#00aa00', blend: 'multiply', animate: { scaleX: [{ t: 0, value: 1 }, { t: 1, value: 2 }] } },
      ],
    } as never);
    p.objects = p.objects.map((o) => (o.id === 'r' ? { ...o, colorTracks: { fill: [{ time: 0, value: '#ff0000', easing: 'linear' }, { time: 2, value: '#0000ff', easing: 'linear' }] } } : o));
    const { project, warnings } = roundTrip(p);
    expect(warnings).toEqual([]);
    expect(project.meta).toMatchObject({ width: 200, height: 120, fps: 10, duration: 2 });
    for (const t of [0, 0.5, 1.3, 1.9]) expect(diffRatio(p, project, t), `t=${t}`).toBeLessThan(0.01);
  });

  it('a rotated child under a non-uniformly scaled group (skew)', () => {
    const p = createProject({ width: 160, height: 160, fps: 4, duration: 1 });
    p.assets.push(createVectorAsset('rect', { id: 'ra', style: { fill: '#cc3300', stroke: '#002244', strokeWidth: 3 } }));
    p.objects.push({ ...createGroupObject({ id: 'g', zOrder: 0, anchorX: 0, anchorY: 0 }), base: { x: 30, y: 20, scaleX: 2, scaleY: 0.6, rotation: 15, opacity: 1 } });
    p.objects.push(createSceneObject('ra', { id: 'child', parentId: 'g', zOrder: 0, anchorMode: 'fraction', anchorX: 0.5, anchorY: 0.5, base: { x: 10, y: 20, scaleX: 1, scaleY: 1, rotation: 40, opacity: 0.8 }, shapeBase: { width: 30, height: 30 }, tracks: { rotation: [{ time: 0, value: 40, easing: 'linear' }, { time: 1, value: 130, easing: 'linear' }] } }));
    const { project } = roundTrip(p);
    expect(project.objects.some((o) => o.base.skewX || o.tracks.skewX)).toBe(true);
    for (const t of [0, 0.5, 0.75]) expect(diffRatio(p, project, t), `t=${t}`).toBeLessThan(0.01);
  });

  it('a path morph and a compound (holed) path', () => {
    const P = (pts: number[][]) => ({ closed: true, nodes: pts.map(([x, y]) => ({ anchor: { x, y } })) });
    const p = createProject({ width: 120, height: 120, fps: 10, duration: 1 });
    p.assets.push(createVectorAsset('path', { id: 'ringA', path: P([[0, 0], [100, 0], [100, 100], [0, 100]]), compoundRings: [P([[30, 30], [30, 70], [70, 70], [70, 30]])], style: { fill: '#333399', stroke: 'none', strokeWidth: 0 } }));
    p.assets.push(createVectorAsset('path', { id: 'mA', path: P([[0, 40], [40, 0], [80, 40]]), style: { fill: '#ffaa00', stroke: '#000000', strokeWidth: 2 } }));
    p.objects.push(createSceneObject('ringA', { id: 'ring', zOrder: 0, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 10, y: 10 } }));
    p.objects.push(createSceneObject('mA', {
      id: 'm', zOrder: 1, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 20, y: 20 },
      shapeTrack: [{ time: 0, path: P([[0, 40], [40, 0], [80, 40]]), easing: 'linear' }, { time: 1, path: P([[0, 80], [40, 40], [80, 80]]), easing: 'linear' }],
    }));
    const { project } = roundTrip(p);
    for (const t of [0, 0.4, 0.9]) expect(diffRatio(p, project, t), `t=${t}`).toBeLessThan(0.01);
  });

  it('linear and radial gradients', () => {
    const p = createProject({ width: 200, height: 100, fps: 4, duration: 1 });
    p.assets.push(createVectorAsset('rect', { id: 'la', style: { fill: '#000000', stroke: 'none', strokeWidth: 0, fillGradient: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0.5, stops: [{ offset: 0, color: '#ff0000' }, { offset: 0.6, color: '#ffff00', opacity: 0.5 }, { offset: 1, color: '#0000ff' }] } } }));
    p.assets.push(createVectorAsset('ellipse', { id: 'ra', style: { fill: '#000000', stroke: 'none', strokeWidth: 0, fillGradient: { type: 'radial', cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#008800' }] } } }));
    p.objects.push(createSceneObject('la', { id: 'lin', zOrder: 0, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 10, y: 10 }, shapeBase: { width: 100, height: 80 } }));
    p.objects.push(createSceneObject('ra', { id: 'rad', zOrder: 1, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 120, y: 15 }, shapeBase: { radiusX: 35, radiusY: 35 } }));
    const { project } = roundTrip(p);
    for (const t of [0, 0.5]) expect(diffRatio(p, project, t), `t=${t}`).toBeLessThan(0.02);
  });

  it('an animated trim (draw-on) and a dashed stroke', () => {
    const P = (pts: number[][], closed = false) => ({ closed, nodes: pts.map(([x, y]) => ({ anchor: { x, y } })) });
    const p = createProject({ width: 200, height: 100, fps: 4, duration: 1 });
    p.assets.push(createVectorAsset('path', { id: 'ta', path: P([[0, 0], [80, 0], [80, 60], [0, 60]], true), style: { fill: '#ddeeff', stroke: '#cc0000', strokeWidth: 6, strokeLinecap: 'round' } }));
    p.assets.push(createVectorAsset('path', { id: 'da', path: P([[0, 30], [70, 0], [70, 60]]), style: { fill: 'none', stroke: '#003366', strokeWidth: 5, strokeDasharray: [0.1, 0.05], strokeDashoffset: 0.02 } }));
    p.objects.push(createSceneObject('ta', {
      id: 'trim', zOrder: 0, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 10, y: 20 },
      trim: { start: 0, end: 0.2, offset: 0.1, endTrack: [{ time: 0, value: 0.2, easing: 'linear' }, { time: 1, value: 0.9, easing: 'linear' }] },
    }));
    p.objects.push(createSceneObject('da', { id: 'dash', zOrder: 1, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 110, y: 20 } }));
    const { project } = roundTrip(p);
    for (const t of [0, 0.5, 0.75]) expect(diffRatio(p, project, t), `t=${t}`).toBeLessThan(0.02);
  });

  it('alpha, inverted and luminance masks come back from track mattes', () => {
    const rectAsset = (id: string, fill: string) => createVectorAsset('rect', { id, style: { fill, stroke: 'none', strokeWidth: 0 } });
    const p = createProject({ width: 240, height: 100, fps: 4, duration: 1 });
    p.assets.push(rectAsset('bgA', '#eeeeee'), rectAsset('red', '#dd0000'), rectAsset('blue', '#0000dd'), rectAsset('green', '#00aa00'));
    p.assets.push(createVectorAsset('ellipse', { id: 'maskA', style: { fill: '#000000', stroke: 'none', strokeWidth: 0 } }));
    p.assets.push(createVectorAsset('rect', { id: 'lumA', style: { fill: '#999999', stroke: 'none', strokeWidth: 0 } }));
    const box = (id: string, assetId: string, x: number, z: number, extra = {}) =>
      createSceneObject(assetId, { id, zOrder: z, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x, y: 10 }, shapeBase: { width: 70, height: 80 }, ...extra });
    p.objects.push(box('bg', 'bgA', 0, 0, { shapeBase: { width: 240, height: 100 }, base: { ...base } }));
    p.objects.push(box('r', 'red', 5, 1, { maskedBy: 'm1' }));
    p.objects.push(createSceneObject('maskA', {
      id: 'm1', zOrder: 2, isMask: true, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 40, y: 50 }, shapeBase: { radiusX: 30, radiusY: 25 },
      tracks: { x: [{ time: 0, value: 30, easing: 'linear' }, { time: 1, value: 50, easing: 'linear' }] },
    }));
    p.objects.push(box('b', 'blue', 85, 3, { maskedBy: 'm2' }));
    p.objects.push(createSceneObject('maskA', { id: 'm2', zOrder: 4, isMask: true, maskInvert: true, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { ...base, x: 120, y: 50 }, shapeBase: { radiusX: 20, radiusY: 20 } }));
    p.objects.push(box('g', 'green', 165, 5, { maskedBy: 'm3' }));
    p.objects.push(box('m3', 'lumA', 175, 6, { isMask: true, maskType: 'luminance', shapeBase: { width: 40, height: 60 } }));
    const { project, warnings } = roundTrip(p);
    expect(warnings).toEqual([]);
    const masks = project.objects.filter((o) => o.isMask);
    expect(masks).toHaveLength(3);
    expect(masks.some((m) => m.maskInvert)).toBe(true);
    expect(masks.some((m) => m.maskType === 'luminance')).toBe(true);
    for (const t of [0, 0.5, 0.75]) expect(diffRatio(p, project, t), `t=${t}`).toBeLessThan(0.01);
  });

  it('an image layer comes back as a bitmap', () => {
    const png = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="10" height="10" fill="#ff0000"/><rect x="10" width="10" height="10" fill="#0000ff"/></svg>').render().asPng();
    const p = createProject({ width: 120, height: 100, fps: 4, duration: 1 });
    p.assets.push({ id: 'img', kind: 'image', name: 'pic', mimeType: 'image/png', dataUrl: `data:image/png;base64,${Buffer.from(png).toString('base64')}`, width: 20, height: 10 });
    p.objects.push(createSceneObject('img', {
      id: 'i', zOrder: 0, anchorMode: 'fraction', anchorX: 0.5, anchorY: 0.5, base: { ...base, x: 60, y: 50, scaleX: 3, scaleY: 3 },
      tracks: { rotation: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 90, easing: 'linear' }] },
    }));
    const { project } = roundTrip(p);
    expect(project.assets.filter((a) => a.kind === 'image')).toHaveLength(1);
    for (const t of [0, 0.5, 0.75]) expect(diffRatio(p, project, t), `t=${t}`).toBeLessThan(0.01);
  });
});
