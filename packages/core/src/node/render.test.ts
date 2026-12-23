import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { Resvg } from '@resvg/resvg-js';
import { createProject, createVectorAsset, createSceneObject } from '@savig/engine';
import type { PathData } from '@savig/engine';
import { addRect, addEllipse, addPath, addText, setKeyframe, setTrimKeyframe } from '../build';
import { renderFrameSvg, renderFramePng, renderFrameRgba, renderThumbnail, renderFrames } from './render';
import { encodePng } from './spriteSheet';

const PNG_MAGIC = [137, 80, 78, 71];

const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

function withFade() {
  // a rect whose opacity animates 1 -> 0 over [0, 1]s
  let p = addRect(createProject({ width: 200, height: 100 }), { x: 50, y: 25, width: 40, height: 40, id: 'r', style: { fill: '#3366ff' } }).project;
  p = setKeyframe(p, { objectId: 'r', property: 'opacity', time: 0, value: 1 });
  p = setKeyframe(p, { objectId: 'r', property: 'opacity', time: 1, value: 0 });
  return p;
}

describe('core/render renderFrameSvg', () => {
  it('produces a static <svg> with the runtime script stripped', () => {
    const svg = renderFrameSvg(withFade(), 0);
    expect(svg).toMatch(/^<svg/);
    expect(svg).not.toContain('<script');
  });

  it('bakes the frame — opacity differs between t=0 and t=1', () => {
    const p = withFade();
    const at0 = renderFrameSvg(p, 0);
    const at1 = renderFrameSvg(p, 1);
    expect(at0).not.toEqual(at1);
    // at the end of the fade the object's opacity is ~0
    expect(at1).toMatch(/opacity="0(\.0+)?"/);
  });

  it('starts each frame from a clean page (the jsdom page is reused across frames)', () => {
    const a = renderFrameSvg(withFade(), 0);
    const other = addEllipse(createProject({ width: 120, height: 80 }), { x: 40, y: 30, width: 40, height: 20, id: 'e', style: { fill: '#ff0000' } }).project;
    const b = renderFrameSvg(other, 0);
    expect(b).not.toContain('data-savig-object="r"');
    expect(b).toContain('data-savig-object="e"');
    expect(renderFrameSvg(withFade(), 0)).toBe(a);
  });
});

describe('core/render renderFramePng', () => {
  it('rasterizes a frame to a PNG', () => {
    const png = renderFramePng(withFade(), 0, { width: 100 });
    expect([...png.slice(0, 4)]).toEqual(PNG_MAGIC);
    expect(png.length).toBeGreaterThan(100);
  });

  it('renders different bytes at different times (the fade is visible)', () => {
    const p = withFade();
    const a = renderFramePng(p, 0, { width: 100 });
    const b = renderFramePng(p, 1, { width: 100 });
    expect(bytesEqual(a, b)).toBe(false);
  });
});

describe('core/render renderThumbnail / renderFrames', () => {
  it('renderThumbnail returns a PNG', () => {
    const png = renderThumbnail(withFade());
    expect([...png.slice(0, 4)]).toEqual(PNG_MAGIC);
  });

  it('renderFrames returns N PNGs spanning [0, duration]', () => {
    const frames = renderFrames(withFade(), { count: 5, width: 80 });
    expect(frames).toHaveLength(5);
    expect(frames[0].time).toBe(0);
    expect(frames[4].time).toBeCloseTo(1, 5); // duration is 1s (opacity track ends at 1)
    for (const f of frames) expect([...f.png.slice(0, 4)]).toEqual(PNG_MAGIC);
  });
});

describe('renderFrameSvg — multi-scene (8b-2d)', () => {
  function multi() {
    const a = createVectorAsset('rect', { id: 'aRect' });
    const b = createVectorAsset('rect', { id: 'bRect' });
    return { ...createProject(), assets: [a, b], objects: [], scenes: [
      { id: 'scA', name: 'A', objects: [createSceneObject('aRect', { id: 'oa' })], duration: 2 },
      { id: 'scB', name: 'B', objects: [createSceneObject('bRect', { id: 'ob' })], duration: 2 },
    ] };
  }
  function sceneDisplay(svgMarkup: string, sceneId: string): string {
    const doc = new JSDOM(`<!DOCTYPE html><body>${svgMarkup}</body>`).window.document;
    const g = doc.querySelector(`[data-savig-scene="${sceneId}"]`) as HTMLElement;
    return g.style.display;
  }
  it('renders the active scene visible and the inactive scene hidden at master time t', () => {
    const project = multi();
    const at1 = renderFrameSvg(project, 1);   // scene A active
    expect(sceneDisplay(at1, 'scA')).not.toBe('none');
    expect(sceneDisplay(at1, 'scB')).toBe('none');
    const at3 = renderFrameSvg(project, 3);   // scene B active
    expect(sceneDisplay(at3, 'scB')).not.toBe('none');
    expect(sceneDisplay(at3, 'scA')).toBe('none');
  });
});

// resvg <textPath> support probe (text-on-path task 1). This is a smoke test against RAW SVG
// markup (not the project pipeline — Tasks 2-4 wire resolveTextPath into renderDocument/
// frame.ts/Stage; this only answers "does our resvg binding rasterize <textPath> at all, and
// do the glyphs visibly move off the plain-text position". The verdict is recorded in the
// Task 1 report.
describe('resvg <textPath> support probe (text-on-path task 1)', () => {
  function doc(withPath: boolean): string {
    const textContent = withPath
      ? '<textPath href="#tp" startOffset="0">HELLO</textPath>'
      : 'HELLO';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
      <defs><path id="tp" d="M0,50 C30,0 70,0 100,50" pathLength="1"/></defs>
      <text x="10" y="50" font-size="20" fill="#000000">${textContent}</text>
    </svg>`;
  }

  function raster(svg: string): Uint8Array {
    return new Resvg(svg, { fitTo: { mode: 'original' as const }, background: 'white' }).render().asPng();
  }

  it('rasterizes a <textPath> document without throwing, producing non-blank PNG output', () => {
    let png: Uint8Array | undefined;
    expect(() => {
      png = raster(doc(true));
    }).not.toThrow();
    expect([...png!.slice(0, 4)]).toEqual(PNG_MAGIC);
    expect(png!.length).toBeGreaterThan(100);
  });

  it('pixel content differs between <textPath>-bound text and plain text (glyph positions moved)', () => {
    const withPath = raster(doc(true));
    const plain = raster(doc(false));
    expect(bytesEqual(withPath, plain)).toBe(false);
  });
});

// Pin test (task-2 follow-up, text-on-path final review): renderFramePng of a project whose
// text object carries a REAL textPath binding (through the full renderDocument pipeline, not
// the raw-markup probe above) must rasterize cleanly at a non-zero playhead time and must
// produce different pixels than the same project with the binding removed. This pins the
// runtime's `transform=""` identity behavior for a bound `<g data-savig-object>` wrapper
// (bound text carries no transform — resolveTextPath's worldD already carries the target's
// full world transform chain) probed at the text-on-path final review.
describe('renderFramePng — bound text-on-path (task-2 follow-up pin)', () => {
  function boundTextProject(): { project: ReturnType<typeof createProject>; textId: string } {
    const path: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 150, y: 0 } }] };
    let p = createProject({ width: 200, height: 100 });
    const pathResult = addPath(p, { path, id: 'p' });
    p = pathResult.project;
    const textResult = addText(p, { content: 'Hello', x: 10, y: 30, id: 't' });
    p = textResult.project;
    // addText has no DSL builder for the textPath binding itself (dsl.ts precedent: only the
    // textPathOffset TRACK round-trips) — patch the object directly, as the brief specifies.
    p = {
      ...p,
      objects: p.objects.map((o) =>
        o.id === textResult.id ? { ...o, textPath: { pathObjectId: pathResult.id, startOffset: 0 } } : o,
      ),
    };
    return { project: p, textId: textResult.id };
  }

  it('rasterizes without throwing and differs from the same project unbound, at t > 0', () => {
    const { project: bound, textId } = boundTextProject();
    const unbound = {
      ...bound,
      objects: bound.objects.map((o) => (o.id === textId ? { ...o, textPath: undefined } : o)),
    };
    let boundPng: Uint8Array | undefined;
    expect(() => {
      boundPng = renderFramePng(bound, 0.5, { width: 200 });
    }).not.toThrow();
    expect([...boundPng!.slice(0, 4)]).toEqual(PNG_MAGIC);
    const unboundPng = renderFramePng(unbound, 0.5, { width: 200 });
    expect(bytesEqual(boundPng!, unboundPng)).toBe(false);
  });
});

// Mask layers (spec 2026-11-13): resvg honours the alpha <mask> — revealed pixels keep the
// target's paint, masked-out pixels show the background — and the mask follows its animation.
describe('core/render mask layers', () => {
  function masked() {
    let p = addRect(createProject({ width: 100, height: 100 }), { x: 0, y: 0, width: 100, height: 100, id: 't', style: { fill: '#ff0000', stroke: 'none' } }).project;
    p = addRect(p, { x: 0, y: 0, width: 50, height: 100, id: 'm', style: { fill: '#000000', stroke: 'none' } }).project;
    p = { ...p, objects: p.objects.map((o) => (o.id === 'm' ? { ...o, isMask: true } : o.id === 't' ? { ...o, maskedBy: 'm' } : o)) };
    p = setKeyframe(p, { objectId: 'm', property: 'x', time: 0, value: 0 });
    p = setKeyframe(p, { objectId: 'm', property: 'x', time: 1, value: 50 });
    return p;
  }
  const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));

  it('reveals the target only under the mask, and the reveal moves with the mask', () => {
    const p = masked();
    const at0 = renderFrameRgba(p, 0, { width: 100 });
    expect(px(at0, 25, 50)).toEqual([255, 0, 0]);
    expect(px(at0, 75, 50)).toEqual([255, 255, 255]);
    const at1 = renderFrameRgba(p, 1, { width: 100 });
    expect(px(at1, 25, 50)).toEqual([255, 255, 255]);
    expect(px(at1, 75, 50)).toEqual([255, 0, 0]);
  });
});

// Mask modes (spec 2026-11-14-mask-modes): resvg honours luminance and the inverted wrapper mask.
describe('core/render mask modes', () => {
  const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
  /** A red target under a mask covering the left half, painted `fill`. */
  function masked(fill: string, extra: Record<string, unknown>) {
    let p = addRect(createProject({ width: 100, height: 100 }), { x: 0, y: 0, width: 100, height: 100, id: 't', style: { fill: '#ff0000', stroke: 'none' } }).project;
    p = addRect(p, { x: 0, y: 0, width: 50, height: 100, id: 'm', style: { fill, stroke: 'none' } }).project;
    return { ...p, objects: p.objects.map((o) => (o.id === 'm' ? { ...o, isMask: true, ...extra } : o.id === 't' ? { ...o, maskedBy: 'm' } : o)) };
  }

  it('inverted: hides under the mask, shows everywhere else', () => {
    const img = renderFrameRgba(masked('#000000', { maskInvert: true }), 0, { width: 100 });
    expect(px(img, 25, 50)).toEqual([255, 255, 255]);
    expect(px(img, 75, 50)).toEqual([255, 0, 0]);
  });

  it('luminance: a black mask hides, a white one reveals, grey half-reveals; inverted flips it', () => {
    expect(px(renderFrameRgba(masked('#000000', { maskType: 'luminance' }), 0, { width: 100 }), 25, 50)).toEqual([255, 255, 255]);
    expect(px(renderFrameRgba(masked('#ffffff', { maskType: 'luminance' }), 0, { width: 100 }), 25, 50)).toEqual([255, 0, 0]);
    const [, g] = px(renderFrameRgba(masked('#808080', { maskType: 'luminance' }), 0, { width: 100 }), 25, 50);
    expect(g).toBeGreaterThan(100);
    expect(g).toBeLessThan(160);
    const inv = renderFrameRgba(masked('#ffffff', { maskType: 'luminance', maskInvert: true }), 0, { width: 100 });
    expect(px(inv, 25, 50)).toEqual([255, 255, 255]);
    expect(px(inv, 75, 50)).toEqual([255, 0, 0]);
  });
});

// Filters (spec 2026-11-13-filters): resvg draws all four primitives, so raster == preview.
describe('core/render filters', () => {
  const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
  const square = () => addRect(createProject({ width: 100, height: 100 }), { x: 40, y: 40, width: 20, height: 20, id: 's', style: { fill: '#ff0000', stroke: 'none' } }).project;
  const withFilters = (p: ReturnType<typeof square>, filters: NonNullable<ReturnType<typeof square>['objects'][number]['filters']>) =>
    ({ ...p, objects: p.objects.map((o) => (o.id === 's' ? { ...o, filters } : o)) });

  it('blur spreads paint outside the shape', () => {
    const plain = renderFrameRgba(square(), 0, { width: 100 });
    expect(px(plain, 37, 50)).toEqual([255, 255, 255]);
    const blurred = renderFrameRgba(withFilters(square(), [{ id: 'b', kind: 'blur', params: { blur: 4 } }]), 0, { width: 100 });
    const [, g] = px(blurred, 37, 50);
    expect(g).toBeLessThan(255);
    expect(px(blurred, 50, 50)[0]).toBeGreaterThan(200);
  });

  it('drop shadow lands down-right of the shape', () => {
    const img = renderFrameRgba(withFilters(square(), [{ id: 'd', kind: 'dropShadow', params: { dx: 10, dy: 10, blur: 0, opacity: 1 }, color: '#0000ff' }]), 0, { width: 100 });
    expect(px(img, 65, 65)).toEqual([0, 0, 255]);
    expect(px(img, 35, 35)).toEqual([255, 255, 255]);
    expect(px(img, 50, 50)).toEqual([255, 0, 0]);
  });

  it('brightness lifts the colour', () => {
    const img = renderFrameRgba(withFilters(square(), [{ id: 'c', kind: 'adjustColor', params: { brightness: 0.5 } }]), 0, { width: 100 });
    const [r, g, b] = px(img, 50, 50);
    expect(r).toBe(255);
    expect(g).toBeGreaterThan(100);
    expect(b).toBeGreaterThan(100);
  });

  it('bevel lights the top-left inner edge and shades the bottom-right', () => {
    const img = renderFrameRgba(withFilters(square(), [{ id: 'v', kind: 'bevel', params: { blur: 2, strength: 1, distance: 3, angle: 45 } }]), 0, { width: 100 });
    const lit = px(img, 41, 41);
    const shaded = px(img, 58, 58);
    expect(lit[1]).toBeGreaterThan(shaded[1]);
    expect(lit[1]).toBeGreaterThan(40);
    expect(shaded[0]).toBeLessThan(200);
    // inner bevel stays inside the shape
    expect(px(img, 36, 36)).toEqual([255, 255, 255]);
    expect(px(img, 50, 50)[0]).toBeGreaterThan(200);
  });

  it('gradient glow paints its ramp outside the shape', () => {
    const img = renderFrameRgba(
      withFilters(square(), [
        { id: 'g', kind: 'gradientGlow', params: { blur: 6, strength: 2, distance: 0 }, ramp: [{ offset: 0, color: '#00ff00', opacity: 0 }, { offset: 1, color: '#0000ff', opacity: 1 }] },
      ]),
      0,
      { width: 100 },
    );
    const [r, , b] = px(img, 38, 50);
    expect(b).toBeGreaterThan(r);
    expect(px(img, 5, 5)).toEqual([255, 255, 255]);
    expect(px(img, 50, 50)[0]).toBeGreaterThan(200);
  });

  it('gradient bevel renders and keeps the centre', () => {
    const img = renderFrameRgba(withFilters(square(), [{ id: 'gb', kind: 'gradientBevel', params: { blur: 2, strength: 1, distance: 3 } }]), 0, { width: 100 });
    expect(px(img, 50, 50)[0]).toBeGreaterThan(200);
    expect(px(img, 36, 36)).toEqual([255, 255, 255]);
    const edge = px(img, 41, 41);
    expect(edge).not.toEqual([255, 0, 0]);
  });
});

// Bitmap import (spec 2026-11-15-bitmap-import): resvg draws an embedded PNG, and guides never raster.
describe('core/render bitmap images and guides', () => {
  const RED_2X2 =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
  const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
  function withImage(guide: boolean) {
    const p = createProject({ width: 100, height: 100 });
    p.assets.push({ id: 'img', kind: 'image', name: 'Red', mimeType: 'image/png', dataUrl: RED_2X2, width: 50, height: 100 });
    p.objects.push({ ...createSceneObject('img', { id: 'photo', anchorX: 25, anchorY: 50 }), ...(guide ? { guide: true } : {}) });
    return p;
  }

  it('rasters the image stretched over its box', () => {
    const img = renderFrameRgba(withImage(false), 0);
    expect(px(img, 10, 10)).toEqual([255, 0, 0]);
    expect(px(img, 40, 90)).toEqual([255, 0, 0]);
    expect(px(img, 75, 50)).toEqual([255, 255, 255]);
  });

  it('a guide image is not drawn', () => {
    const img = renderFrameRgba(withImage(true), 0);
    expect(px(img, 10, 10)).toEqual([255, 255, 255]);
  });
});

describe('bitmap smoothing in the raster (roadmap 17 library)', () => {
  // A 2×1 bitmap, red | blue, stretched to 100×50: smoothed, the middle blends; sharp, it doesn't.
  const pngOf = (w: number, h: number, rgba: number[]) => `data:image/png;base64,${Buffer.from(encodePng(w, h, new Uint8Array(rgba))).toString('base64')}`;
  const RB = pngOf(2, 1, [255, 0, 0, 255, 0, 0, 255, 255]);
  const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
  function doc(smoothing?: false) {
    const p = createProject({ width: 100, height: 50 });
    p.assets.push({ id: 'img', kind: 'image', name: 'RB', mimeType: 'image/png', dataUrl: RB, width: 100, height: 50, ...(smoothing === false ? { smoothing } : {}) });
    p.objects.push(createSceneObject('img', { id: 'photo', anchorX: 50, anchorY: 25 }));
    return p;
  }

  it('smoothing off keeps the pixels sharp; on (the default) blends them', () => {
    const sharp = renderFrameRgba(doc(false), 0);
    expect(px(sharp, 45, 25)).toEqual([255, 0, 0]);
    expect(px(sharp, 55, 25)).toEqual([0, 0, 255]);
    const smooth = renderFrameRgba(doc(), 0);
    const mid = px(smooth, 45, 25);
    expect(mid[0]).toBeLessThan(255);
    expect(mid[2]).toBeGreaterThan(0);
  });
});

describe('blend modes in the raster (spec 2026-11-15-blend-modes)', () => {
  it('multiply darkens what lies beneath; normal does not', () => {
    let p = createProject({ width: 40, height: 20 });
    p = addRect(p, { x: 0, y: 0, width: 40, height: 20, id: 'blue', style: { fill: '#0000ff', stroke: 'none', strokeWidth: 0 } }).project;
    p = addRect(p, { x: 10, y: 0, width: 20, height: 20, id: 'red', style: { fill: '#ff0000', stroke: 'none', strokeWidth: 0 } }).project;
    const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
    expect(px(renderFrameRgba(p, 0), 20, 10)).toEqual([255, 0, 0]);
    const blended = { ...p, objects: p.objects.map((o) => (o.id === 'red' ? { ...o, blendMode: 'multiply' as const } : o)) };
    const img = renderFrameRgba(blended, 0);
    expect(px(img, 20, 10)).toEqual([0, 0, 0]);
    expect(px(img, 5, 10)).toEqual([0, 0, 255]);
  });
});

describe('pathLength-normalized strokes in the raster (roadmap 6)', () => {
  // resvg ignores pathLength; renderFrameSvg bakes it to absolute units so these match the editor.
  const line = (): PathData => ({ closed: false, nodes: [{ anchor: { x: 10, y: 10 } }, { anchor: { x: 190, y: 10 } }] });
  const px = (img: { width: number; pixels: Uint8Array }, x: number, y: number) => Array.from(img.pixels.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
  const black = [0, 0, 0];
  const white = [255, 255, 255];

  it('a normalized dash pattern draws real dashes and gaps along the path', () => {
    const p = addPath(createProject({ width: 200, height: 20 }), {
      path: line(), id: 'd', style: { fill: 'none', stroke: '#000000', strokeWidth: 6, strokeDasharray: [0.25, 0.25] },
    }).project;
    const img = renderFrameRgba(p, 0);
    // 180px line: dash 10..55, gap 55..100, dash 100..145, gap 145..190
    expect(px(img, 30, 10)).toEqual(black);
    expect(px(img, 78, 10)).toEqual(white);
    expect(px(img, 120, 10)).toEqual(black);
    expect(px(img, 168, 10)).toEqual(white);
    expect(renderFrameSvg(p, 0)).not.toContain('pathLength');
  });

  it('a trim path draws on over time (start..end window)', () => {
    let p = addPath(createProject({ width: 200, height: 20, duration: 1 }), {
      path: line(), id: 't', style: { fill: 'none', stroke: '#000000', strokeWidth: 6 },
    }).project;
    p = setTrimKeyframe(p, { objectId: 't', prop: 'end', time: 0, value: 0.25 });
    p = setTrimKeyframe(p, { objectId: 't', prop: 'end', time: 1, value: 0.75 });
    const at0 = renderFrameRgba(p, 0);
    expect(px(at0, 30, 10)).toEqual(black); // inside the first quarter
    expect(px(at0, 100, 10)).toEqual(white); // not drawn yet
    const at1 = renderFrameRgba(p, 1);
    expect(px(at1, 100, 10)).toEqual(black);
    expect(px(at1, 175, 10)).toEqual(white); // the last quarter stays undrawn
  });

  it('dashes on rects and ellipses use their real perimeter', () => {
    let p = createProject({ width: 120, height: 120 });
    p = addRect(p, { x: 10, y: 10, width: 100, height: 100, id: 'r', style: { fill: 'none', stroke: '#000000', strokeWidth: 4, strokeDasharray: [0.5, 0.5] } }).project;
    const svg = renderFrameSvg(p, 0);
    expect(svg).toMatch(/stroke-dasharray="200 200"/);
    let q = createProject({ width: 120, height: 120 });
    q = addEllipse(q, { x: 10, y: 10, width: 100, height: 100, id: 'e', style: { fill: 'none', stroke: '#000000', strokeWidth: 4, strokeDasharray: [0.5, 0.5] } }).project;
    const [a] = /stroke-dasharray="([\d.]+) /.exec(renderFrameSvg(q, 0))!.slice(1).map(Number);
    expect(a).toBeCloseTo(Math.PI * 50, 1);
  });
});
