import { describe, expect, it } from 'vitest';
import { brushSource, brushStrokeDs, brushStrokeSvg, hasStrokeBrush, isStrokeBrushMode } from './artBrush';
import { applyStrokeBrush } from './strokeBrushApply';
import { createSceneObject, createSymbolAsset, createVectorAsset } from '../project';
import type { Asset, PathData } from '../types';

const box = (x0: number, y0: number, x1: number, y1: number): PathData => ({
  closed: true,
  nodes: [{ anchor: { x: x0, y: y0 } }, { anchor: { x: x1, y: y0 } }, { anchor: { x: x1, y: y1 } }, { anchor: { x: x0, y: y1 } }],
});

/** A symbol "Leaf": a 40 x 10 red bar drawn at its origin. */
function leafLibrary(): { assets: Asset[]; symbolId: string } {
  const bar = createVectorAsset('path', { id: 'bar', path: box(0, 0, 40, 10), style: { fill: '#ff0000', stroke: 'none', strokeWidth: 0 } });
  const sym = createSymbolAsset({ id: 'leaf', name: 'Leaf', objects: [createSceneObject('bar', { id: 'barObj', anchorX: 0, anchorY: 0 })], width: 40, height: 10 });
  return { assets: [bar, sym], symbolId: 'leaf' };
}

const line: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 100 } }, { anchor: { x: 200, y: 100 } }] };

function numbers(d: string): number[][] {
  return [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

describe('art / pattern brush geometry', () => {
  it('reads a symbol into pieces with its colours and bounds', () => {
    const { assets } = leafLibrary();
    const src = brushSource(assets, 'leaf')!;
    expect(src.pieces).toHaveLength(1);
    expect(src.pieces[0]).toMatchObject({ closed: true, fill: '#ff0000', stroke: 'none' });
    expect([src.minX, src.maxX, src.minY, src.maxY]).toEqual([0, 40, 0, 10]);
    expect(brushSource(assets, 'nope')).toBeNull();
    expect(brushSource(assets, 'leaf')).toBe(src); // cached per asset list
    // A plain drawing works as a brush too.
    expect(brushSource(assets, 'bar')).toMatchObject({ minX: 0, maxX: 40, minY: 0, maxY: 10 });
  });

  it('art stretches one copy over the whole path, centred on it', () => {
    const src = brushSource(leafLibrary().assets, 'leaf')!;
    const [d] = brushStrokeDs(line, { assetId: 'leaf', mode: 'art' }, src);
    const pts = numbers(d);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(0, 3);
    expect(Math.max(...xs)).toBeCloseTo(200, 3);
    expect(Math.min(...ys)).toBeCloseTo(95, 3);
    expect(Math.max(...ys)).toBeCloseTo(105, 3);
    expect(d.match(/Z/g)).toHaveLength(1);
  });

  it('pattern repeats whole copies with spacing; scale and flip size and mirror', () => {
    const src = brushSource(leafLibrary().assets, 'leaf')!;
    const [d] = brushStrokeDs(line, { assetId: 'leaf', mode: 'pattern', spacing: 10 }, src);
    expect(d.match(/Z/g)).toHaveLength(4); // 200 / (40 + 10)
    const [big] = brushStrokeDs(line, { assetId: 'leaf', mode: 'art', scale: 2 }, src);
    const ys = numbers(big).map((p) => p[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(20, 3);
    // Same vertex count on every path: animated paths interpolate.
    const bent: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 }, in: { x: -40, y: -60 } }] };
    expect(numbers(brushStrokeDs(bent, { assetId: 'leaf', mode: 'art' }, src)[0])).toHaveLength(numbers(big).length);
    const flipped = brushStrokeDs(line, { assetId: 'leaf', mode: 'art', flip: true }, src)[0];
    expect(numbers(flipped)[0][1]).toBeCloseTo(200 - numbers(brushStrokeDs(line, { assetId: 'leaf', mode: 'art' }, src)[0])[0][1], 3);
  });

  it('svg markup is one group of piece paths in the drawing\'s colours', () => {
    const src = brushSource(leafLibrary().assets, 'leaf')!;
    const svg = brushStrokeSvg(line, { assetId: 'leaf', mode: 'art' }, src);
    expect(svg).toMatch(/^<g data-savig-brush=""><path d="M[^"]+" fill="#ff0000" stroke="none"\/><\/g>$/);
    expect(isStrokeBrushMode('art')).toBe(true);
    expect(isStrokeBrushMode('stamp')).toBe(false);
    expect(hasStrokeBrush({ fill: 'none', stroke: '#000', strokeWidth: 1 })).toBe(false);
  });
});

describe('applyStrokeBrush', () => {
  it('puts a brush on a path, converts a rect, refuses bad input, clears', () => {
    const lib = leafLibrary();
    const path = createVectorAsset('path', { id: 'p', path: line, style: { fill: 'none', stroke: '#000000', strokeWidth: 2 } });
    const rect = createVectorAsset('rect', { id: 'r', style: { fill: '#00f', stroke: '#000000', strokeWidth: 2 } });
    const objects = [createSceneObject('p', { id: 'line' }), createSceneObject('r', { id: 'box', shapeBase: { width: 50, height: 30 } })];
    const assets: Asset[] = [...lib.assets, path, rect];
    const on = applyStrokeBrush(objects, assets, 'line', { assetId: 'leaf', mode: 'pattern', spacing: 5, scale: 1000 }, 0);
    if ('refused' in on) throw new Error(on.refused);
    const style = (on.assets.find((a) => a.id === 'p') as { style: { strokeBrush?: unknown } }).style;
    expect(style.strokeBrush).toEqual({ assetId: 'leaf', mode: 'pattern', spacing: 5, scale: 100 });
    const conv = applyStrokeBrush(objects, assets, 'box', { assetId: 'leaf', mode: 'art' }, 0);
    if ('refused' in conv) throw new Error(conv.refused);
    expect(conv.assets.find((a) => a.id === 'r')).toMatchObject({ shapeType: 'path', style: { strokeBrush: { assetId: 'leaf', mode: 'art' } } });
    expect(applyStrokeBrush(objects, assets, 'line', { assetId: 'nope', mode: 'art' }, 0)).toEqual({ refused: 'no-drawing' });
    expect(applyStrokeBrush(objects, assets, 'line', { assetId: 'leaf', mode: 'stamp' as never }, 0)).toEqual({ refused: 'bad-brush' });
    expect(applyStrokeBrush(objects, assets, 'line', { assetId: 'p', mode: 'art' }, 0)).toEqual({ refused: 'self' });
    const off = applyStrokeBrush(objects, on.assets, 'line', null, 0);
    if ('refused' in off) throw new Error(off.refused);
    expect((off.assets.find((a) => a.id === 'p') as { style: object }).style).not.toHaveProperty('strokeBrush');
  });
});
