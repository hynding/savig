import { describe, expect, it } from 'vitest';
import type { PathData, SceneObject, VectorAsset } from './types';
import { computeShapeModifyEffect, expandFillRings, optimizePathData, shapeModifyBlocker, smoothPathData, straightenPathData } from './shapeModify';
import { pathBounds } from './path';
import { ringArea } from './geom/boolean';
import { flattenPath } from './geom/arcLength';
import { ellipsePathData } from './pencil';

const square = (x: number, y: number, s: number): PathData => ({
  closed: true,
  nodes: [{ anchor: { x, y } }, { anchor: { x: x + s, y } }, { anchor: { x: x + s, y: y + s } }, { anchor: { x, y: y + s } }],
});
const area = (p: PathData) => Math.abs(ringArea(flattenPath(p).pts));
/** A wobbly circle: many straight segments with noise. */
const wobbly = (): PathData => ({
  closed: true,
  nodes: Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    const r = 50 + (i % 2 ? 3 : -3);
    return { anchor: { x: 100 + Math.cos(a) * r, y: 100 + Math.sin(a) * r } };
  }),
});

describe('shapeModify', () => {
  it('smooth rounds a square without shrinking it much and stays closed', () => {
    const out = smoothPathData(square(0, 0, 100));
    expect(out.closed).toBe(true);
    expect(out.nodes.some((n) => n.in || n.out)).toBe(true);
    const a = area(out);
    expect(a).toBeGreaterThan(7500);
    expect(a).toBeLessThan(10200);
    expect(Math.min(...flattenPath(out).pts.map((p) => Math.hypot(p.x, p.y)))).toBeGreaterThan(2);
    // corners got cut: no node sits exactly on (0,0)
    const b = pathBounds(out);
    expect(b.width).toBeGreaterThan(80);
  });

  it('smooth evens out a wobbly circle', () => {
    const out = smoothPathData(wobbly());
    expect(out.nodes.length).toBeLessThan(48);
    expect(out.closed).toBe(true);
  });

  it('straighten turns a near-circle into an ellipse and a wobbly square into a rectangle', () => {
    const circle = straightenPathData(wobbly());
    expect(circle.nodes).toHaveLength(4);
    const sq: PathData = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 50, y: 1 }, in: { x: -10, y: -2 }, out: { x: 10, y: 2 } }, { anchor: { x: 100, y: 0 } }, { anchor: { x: 100, y: 100 } }, { anchor: { x: 0, y: 100 } }] };
    const rect = straightenPathData(sq);
    expect(rect.nodes).toHaveLength(4);
    expect(rect.nodes.every((n) => !n.in && !n.out)).toBe(true);
    // an open wavy line becomes straight runs
    const open: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 0 }, out: { x: 20, y: 3 } }, { anchor: { x: 100, y: 0 }, in: { x: -20, y: 3 } }] };
    const line = straightenPathData(open);
    expect(line.closed).toBe(false);
    expect(line.nodes.every((n) => !n.in && !n.out)).toBe(true);
  });

  it('optimize reduces nodes and never adds them', () => {
    const many = wobbly();
    const out = optimizePathData(many, 80);
    expect(out.nodes.length).toBeLessThan(many.nodes.length);
    const ell = ellipsePathData(0, 0, 50, 30);
    expect(optimizePathData(ell, 0).nodes.length).toBeLessThanOrEqual(4);
  });

  it('expand fill grows and insets a square; a big inset removes it', () => {
    const grown = expandFillRings([square(0, 0, 100)], 10);
    expect(grown).toHaveLength(1);
    const b = pathBounds(grown[0]);
    expect(b.width).toBeCloseTo(120, 0);
    expect(area(grown[0])).toBeGreaterThan(14000);
    const inset = expandFillRings([square(0, 0, 100)], -10);
    expect(pathBounds(inset[0]).width).toBeCloseTo(80, 0);
    expect(expandFillRings([square(0, 0, 100)], -60)).toEqual([]);
  });

  it('expand keeps holes of compound shapes', () => {
    const rings = expandFillRings([square(0, 0, 100), square(30, 30, 40)], -5);
    expect(rings).toHaveLength(2);
    expect(pathBounds(rings[1]).width).toBeCloseTo(50, 0);
  });

  it('effect pins the anchor, drops primitive and respects Stage scale', () => {
    const asset: VectorAsset = { id: 'a', kind: 'vector', name: 'p', shapeType: 'path', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 }, path: square(0, 0, 100), primitive: { kind: 'polygon', cx: 0, cy: 0, radius: 1, rotation: 0, sides: 4, cornerRadius: 0 } };
    const obj = { id: 'o', assetId: 'a', name: 'p', zOrder: 0, anchorMode: 'fraction', anchorX: 0.5, anchorY: 0.5, base: { x: 0, y: 0, scaleX: 2, scaleY: 2, rotation: 0, opacity: 1 }, tracks: {} } as unknown as SceneObject;
    expect(shapeModifyBlocker(obj, asset, { kind: 'expand', distance: 10 }, [obj])).toBeNull();
    const eff = computeShapeModifyEffect(obj, asset, { kind: 'expand', distance: 10 })!;
    expect(eff.nextAsset.primitive).toBeUndefined();
    expect(eff.nextObj.anchorMode).toBe('absolute');
    expect(eff.nextObj.anchorX).toBe(50);
    // 10 Stage px at scale 2 = 5 local units
    expect(pathBounds(eff.nextAsset.path!).width).toBeCloseTo(110, 0);
    expect(shapeModifyBlocker({ ...obj, skin: {} } as unknown as SceneObject, asset, { kind: 'smooth' }, [])).toBe('skinned to bones');
    expect(shapeModifyBlocker(obj, { ...asset, path: { ...square(0, 0, 1), closed: false } }, { kind: 'expand', distance: 1 }, [])).toMatch(/open path/);
  });
});
