import { describe, expect, it } from 'vitest';
import { buildTransform } from '@savig/engine';
import { apply, gradientForBox, matToTransform, readColor, readFill, type Mat } from './geometry';
import { parseXml } from './xml';

/** Where Savig's transform string sends a point (parses translate/rotate/skewX/scale). */
function savigApply(t: ReturnType<typeof matToTransform>, ax: number, ay: number, x: number, y: number) {
  let m: Mat = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  const mul = (p: Mat, q: Mat): Mat => ({ a: p.a * q.a + p.c * q.b, b: p.b * q.a + p.d * q.b, c: p.a * q.c + p.c * q.d, d: p.b * q.c + p.d * q.d, tx: p.a * q.tx + p.c * q.ty + p.tx, ty: p.b * q.tx + p.d * q.ty + p.ty });
  for (const [, op, args] of buildTransform(t, ax, ay).matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = args.split(',').map(Number);
    if (op === 'translate') m = mul(m, { a: 1, b: 0, c: 0, d: 1, tx: v[0], ty: v[1] });
    if (op === 'scale') m = mul(m, { a: v[0], b: 0, c: 0, d: v[1], tx: 0, ty: 0 });
    if (op === 'skewX') m = mul(m, { a: 1, b: 0, c: Math.tan((v[0] * Math.PI) / 180), d: 1, tx: 0, ty: 0 });
    if (op === 'rotate') {
      const rad = (v[0] * Math.PI) / 180;
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      m = mul(m, { a: 1, b: 0, c: 0, d: 1, tx: cx, ty: cy });
      m = mul(m, { a: Math.cos(rad), b: Math.sin(rad), c: -Math.sin(rad), d: Math.cos(rad), tx: 0, ty: 0 });
      m = mul(m, { a: 1, b: 0, c: 0, d: 1, tx: -cx, ty: -cy });
    }
  }
  return apply(m, x, y);
}

describe('xfl geometry', () => {
  it('splits a matrix into a transform that places every point the same', () => {
    for (const m of [
      { a: 1, b: 0, c: 0, d: 1, tx: 30, ty: 40 },
      { a: 0.5, b: 0.866, c: -0.866, d: 0.5, tx: 10, ty: -5 },
      { a: 2, b: 0.3, c: 0.7, d: -1.5, tx: 100, ty: 50 },
    ]) {
      const t = matToTransform(m, 12, 7);
      for (const [x, y] of [[0, 0], [25, 10], [-5, 40]]) {
        const want = apply(m, x, y);
        const got = savigApply(t, 12, 7, x, y);
        expect(got.x).toBeCloseTo(want.x, 2);
        expect(got.y).toBeCloseTo(want.y, 2);
      }
    }
  });

  it('reads colour effects and fills', () => {
    expect(readColor(parseXml('<I><color><Color alphaMultiplier="0.5"/></color></I>'))).toEqual({ opacity: 0.5 });
    expect(readColor(parseXml('<I><color><Color tintMultiplier="0.4" tintColor="#FF0000"/></color></I>'))).toEqual({
      opacity: 1,
      transform: { redMultiplier: 0.6, redOffset: 102, greenMultiplier: 0.6, blueMultiplier: 0.6 },
    });
    expect(readColor(parseXml('<I><color><Color brightness="0.2"/></color></I>')).transform).toEqual({
      redMultiplier: 0.8, redOffset: 51, greenMultiplier: 0.8, greenOffset: 51, blueMultiplier: 0.8, blueOffset: 51,
    });
    expect(readColor(parseXml('<I><color><Color brightness="-0.5"/></color></I>')).transform).toEqual({ redMultiplier: 0.5, greenMultiplier: 0.5, blueMultiplier: 0.5 });
    expect(readColor(parseXml('<I><color><Color redMultiplier="0.2" greenOffset="120" alphaMultiplier="0.8"/></color></I>'))).toEqual({
      opacity: 0.8, transform: { redMultiplier: 0.2, greenOffset: 120 },
    });
    expect(readColor(parseXml('<I><color><Color alphaOffset="-40" alphaMultiplier="0.5"/></color></I>'))).toEqual({
      opacity: 1, transform: { alphaMultiplier: 0.5, alphaOffset: -40 },
    });
    expect(readFill(parseXml('<F><SolidColor color="#00FF00" alpha="0.25"/></F>'))).toEqual({ kind: 'solid', color: '#00ff00', alpha: 0.25 });
  });

  it('places a linear gradient across the shape box', () => {
    const f = readFill(parseXml('<F><LinearGradient><matrix><Matrix a="0.0610" d="0.0610" tx="50" ty="50"/></matrix><GradientEntry color="#000000" ratio="0"/><GradientEntry color="#FFFFFF" ratio="1"/></LinearGradient></F>'));
    if (f.kind !== 'gradient') throw new Error('not a gradient');
    const g = gradientForBox(f, { minX: 0, minY: 0, maxX: 100, maxY: 100 });
    expect(g).toMatchObject({ type: 'linear', y1: 0.5, y2: 0.5 });
    if (g.type === 'linear') {
      expect(g.x1).toBeCloseTo(0, 1);
      expect(g.x2).toBeCloseTo(1, 1);
    }
  });
});
