import { describe, expect, it } from 'vitest';
import { createProject, type Project } from '@savig/engine';
import { addEllipse, addRect } from '../build';
import { addFrameLayer, putInFrameKey } from '../frames';
import { transformFrames } from '../multiFrame';
import { renderFrameRgba } from './render';

function diff(a: Project, b: Project, time: number): number {
  const x = renderFrameRgba(a, time);
  const y = renderFrameRgba(b, time);
  let sum = 0;
  for (let i = 0; i < x.pixels.length; i++) sum += Math.abs(x.pixels[i] - y.pixels[i]);
  return sum / x.pixels.length;
}

function flipbook(): Project {
  let p = createProject({ width: 400, height: 300, fps: 10, duration: 0.3 });
  p = addFrameLayer(p, { id: 'L', keys: [{ time: 0, id: 'k1' }, { time: 0.1, id: 'k2' }, { time: 0.2, id: 'k3' }], end: 0.3 }).project;
  p = addRect(p, { id: 'a', x: 60, y: 60, width: 60, height: 40, style: { fill: '#aa3333' } }).project;
  p = addEllipse(p, { id: 'b', x: 120, y: 90, width: 50, height: 50, style: { fill: '#33aa33' } }).project;
  p = addRect(p, { id: 'c', x: 180, y: 120, width: 30, height: 70, style: { fill: '#3333aa' } }).project;
  p = putInFrameKey(p, 'a', 'L', 'k1');
  p = putInFrameKey(p, 'b', 'L', 'k2');
  p = putInFrameKey(p, 'c', 'L', 'k3');
  return p;
}

describe('transformFrames', () => {
  it('moves, scales and rotates every frame like transforming the whole layer about the origin', () => {
    const p = flipbook();
    const r = transformFrames(p, 'L', { dx: 30, dy: -10, scale: 1.4, rotation: 25, originX: 150, originY: 120 });
    expect(r.ids.sort()).toEqual(['a', 'b', 'c']);
    // Reference: the layer itself turned about the same origin.
    const ref = { ...p, objects: p.objects.map((o) => (o.id === 'L' ? { ...o, anchorX: 150, anchorY: 120, base: { ...o.base, x: 30, y: -10, rotation: 25, scaleX: 1.4, scaleY: 1.4 } } : o)) };
    for (const t of [0, 0.1, 0.2]) expect(diff(ref, r.project, t)).toBeLessThan(0.05);
  });

  it('limits itself to the frame range and defaults the origin to the drawings\' centre', () => {
    const p = flipbook();
    const r = transformFrames(p, 'L', { first: 2, last: 3, dx: 15 });
    expect(r.ids.sort()).toEqual(['b', 'c']);
    const x = (pr: Project, id: string) => pr.objects.find((o) => o.id === id)!.base.x;
    expect(x(r.project, 'a')).toBe(x(p, 'a'));
    expect(x(r.project, 'b')).toBeCloseTo(x(p, 'b') + 15, 6);
    const s = transformFrames(p, 'L', { scale: 2 });
    expect(s.ids).toHaveLength(3);
  });

  it('fails loud', () => {
    const p = flipbook();
    expect(() => transformFrames(p, 'a', {})).toThrow(/not a frame-by-frame layer/);
    expect(() => transformFrames(p, 'L', { first: 5, last: 9 })).toThrow(/no drawings/);
    expect(() => transformFrames(p, 'L', { scale: 0 })).toThrow(/positive/);
  });
});
