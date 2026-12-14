import { describe, expect, it } from 'vitest';
import { ellipsePathData, pencilStroke } from './pencil';
import type { PathData, PathPoint } from './types';

/** Deterministic wobble in [-amp, amp]. */
function jitter(i: number, amp: number): number {
  return Math.sin(i * 12.9898) * amp;
}

function circlePoints(cx: number, cy: number, rx: number, ry: number, n: number, amp = 0, turns = 1): PathPoint[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2 * turns - Math.PI / 2;
    return { x: cx + Math.cos(a) * rx + jitter(i, amp), y: cy + Math.sin(a) * ry + jitter(i + 7, amp) };
  });
}

function polyPoints(corners: PathPoint[], perEdge: number, amp = 0, close = true): PathPoint[] {
  const out: PathPoint[] = [];
  const count = close ? corners.length : corners.length - 1;
  for (let e = 0; e < count; e++) {
    const a = corners[e];
    const b = corners[(e + 1) % corners.length];
    for (let k = 0; k < perEdge; k++) {
      const t = k / perEdge;
      const i = e * perEdge + k;
      out.push({ x: a.x + (b.x - a.x) * t + jitter(i, amp), y: a.y + (b.y - a.y) * t + jitter(i + 3, amp) });
    }
  }
  out.push(close ? { ...corners[0] } : { ...corners[corners.length - 1] });
  return out;
}

/** Point on a path's segment i at parameter t (cubic, handles relative). */
function pointOn(path: PathData, i: number, t: number): PathPoint {
  const a = path.nodes[i];
  const b = path.nodes[(i + 1) % path.nodes.length];
  const p0 = a.anchor;
  const p1 = { x: a.anchor.x + (a.out?.x ?? 0), y: a.anchor.y + (a.out?.y ?? 0) };
  const p2 = { x: b.anchor.x + (b.in?.x ?? 0), y: b.anchor.y + (b.in?.y ?? 0) };
  const p3 = b.anchor;
  const mt = 1 - t;
  const f = (k: 'x' | 'y') => mt ** 3 * p0[k] + 3 * mt * mt * t * p1[k] + 3 * mt * t * t * p2[k] + t ** 3 * p3[k];
  return { x: f('x'), y: f('y') };
}

function maxDeviation(path: PathData, target: (p: PathPoint) => number): number {
  let worst = 0;
  const segs = path.closed ? path.nodes.length : path.nodes.length - 1;
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k <= 20; k++) worst = Math.max(worst, Math.abs(target(pointOn(path, i, k / 20))));
  }
  return worst;
}

describe('pencilStroke', () => {
  it('returns an empty path for fewer than two distinct points', () => {
    expect(pencilStroke([], { mode: 'smooth' }).path.nodes).toEqual([]);
    expect(pencilStroke([{ x: 1, y: 1 }, { x: 1, y: 1 }], { mode: 'ink' }).path.nodes).toEqual([]);
  });

  it('ignores non-finite samples', () => {
    const r = pencilStroke([{ x: 0, y: 0 }, { x: NaN, y: 3 }, { x: 10, y: 0 }], { mode: 'ink' });
    expect(r.path.nodes.map((n) => n.anchor)).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }]);
  });

  it('ink keeps the hand-drawn wobble as a fine polyline', () => {
    const pts = Array.from({ length: 101 }, (_, i) => ({ x: i * 2, y: 50 + jitter(i, 3) }));
    const r = pencilStroke(pts, { mode: 'ink' });
    expect(r.shape).toBe('freehand');
    expect(r.path.closed).toBe(false);
    expect(r.path.nodes.length).toBeGreaterThan(15);
    expect(pencilStroke(pts, { mode: 'smooth' }).path.nodes.length).toBeLessThan(r.path.nodes.length);
    expect(r.path.nodes.every((n) => !n.in && !n.out)).toBe(true);
  });

  it('smooth fits a noisy arc with a few Béziers that stay near the true curve', () => {
    const pts = Array.from({ length: 121 }, (_, i) => {
      const a = Math.PI + (i / 120) * Math.PI; // upper half circle, r 100 around (200, 200)
      return { x: 200 + Math.cos(a) * 100 + jitter(i, 1), y: 200 + Math.sin(a) * 100 + jitter(i + 5, 1) };
    });
    const r = pencilStroke(pts, { mode: 'smooth' });
    expect(r.shape).toBe('curve');
    expect(r.path.closed).toBe(false);
    expect(r.path.nodes.length).toBeGreaterThanOrEqual(2);
    expect(r.path.nodes.length).toBeLessThanOrEqual(6);
    expect(r.path.nodes[0].out).toBeDefined();
    const dev = maxDeviation(r.path, (p) => Math.hypot(p.x - 200, p.y - 200) - 100);
    expect(dev).toBeLessThan(5);
  });

  it('smooth keeps a sharp corner as a corner', () => {
    const pts = polyPoints([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 40, 0.3, false);
    const r = pencilStroke(pts, { mode: 'smooth' });
    const corner = r.path.nodes.find((n) => Math.hypot(n.anchor.x - 100, n.anchor.y) < 3);
    expect(corner).toBeDefined();
    // Incoming handle points back along the top edge, outgoing down the right edge: not collinear.
    const inDir = Math.atan2(corner!.in!.y, corner!.in!.x);
    const outDir = Math.atan2(corner!.out!.y, corner!.out!.x);
    expect(Math.abs(Math.abs(inDir - outDir) - Math.PI)).toBeGreaterThan(0.8);
  });

  it('smooth closes a loop that ends where it began', () => {
    const r = pencilStroke(circlePoints(100, 100, 60, 60, 90, 0.8), { mode: 'smooth' });
    expect(r.path.closed).toBe(true);
    expect(r.path.nodes[0].in).toBeDefined();
    expect(maxDeviation(r.path, (p) => Math.hypot(p.x - 100, p.y - 100) - 60)).toBeLessThan(5);
  });

  it('straighten turns a wobbly loop into a circle', () => {
    const r = pencilStroke(circlePoints(150, 120, 50, 52, 80, 1.5), { mode: 'straighten' });
    expect(r.shape).toBe('circle');
    expect(r.path.closed).toBe(true);
    expect(r.path.nodes).toHaveLength(4);
    expect(maxDeviation(r.path, (p) => Math.hypot(p.x - 150, p.y - 120) - 51)).toBeLessThan(2.5);
  });

  it('straighten turns a squashed loop into an ellipse', () => {
    const r = pencilStroke(circlePoints(150, 120, 90, 40, 100, 1), { mode: 'straighten' });
    expect(r.shape).toBe('ellipse');
    const xs = r.path.nodes.map((n) => n.anchor.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(170);
  });

  it('straighten snaps a wobbly box to a level rectangle', () => {
    const pts = polyPoints([{ x: 10, y: 10 }, { x: 160, y: 13 }, { x: 158, y: 90 }, { x: 12, y: 88 }], 30, 1.2);
    const r = pencilStroke(pts, { mode: 'straighten' });
    expect(r.shape).toBe('rectangle');
    expect(r.path.closed).toBe(true);
    expect(r.path.nodes).toHaveLength(4);
    const [a, b, c, d] = r.path.nodes.map((n) => n.anchor);
    expect(a.y).toBeCloseTo(b.y, 3);
    expect(c.y).toBeCloseTo(d.y, 3);
    expect(a.x).toBeCloseTo(d.x, 3);
    expect(b.x).toBeCloseTo(c.x, 3);
  });

  it('straighten keeps a tilted rectangle tilted', () => {
    const r30 = Math.PI / 6;
    const rot = (x: number, y: number) => ({ x: 100 + x * Math.cos(r30) - y * Math.sin(r30), y: 100 + x * Math.sin(r30) + y * Math.cos(r30) });
    const pts = polyPoints([rot(0, 0), rot(120, 0), rot(120, 60), rot(0, 60)], 30, 0.5);
    const r = pencilStroke(pts, { mode: 'straighten' });
    expect(r.shape).toBe('rectangle');
    const [a, b] = r.path.nodes.map((n) => n.anchor);
    expect((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI).toBeCloseTo(30, 0);
  });

  it('straighten finds a triangle', () => {
    const pts = polyPoints([{ x: 100, y: 10 }, { x: 180, y: 150 }, { x: 20, y: 150 }], 40, 1);
    const r = pencilStroke(pts, { mode: 'straighten' });
    expect(r.shape).toBe('triangle');
    expect(r.path.nodes).toHaveLength(3);
  });

  it('straighten snaps a near-level open line and keeps polylines straight', () => {
    const line = Array.from({ length: 50 }, (_, i) => ({ x: i * 4, y: i * 0.2 + jitter(i, 0.6) }));
    const r = pencilStroke(line, { mode: 'straighten' });
    expect(r.shape).toBe('line');
    expect(r.path.nodes).toHaveLength(2);
    expect(r.path.nodes[1].anchor.y).toBeCloseTo(r.path.nodes[0].anchor.y, 3);

    const zig = polyPoints([{ x: 0, y: 0 }, { x: 100, y: 60 }, { x: 200, y: 0 }], 40, 0.5, false);
    const z = pencilStroke(zig, { mode: 'straighten' });
    expect(z.shape).toBe('polyline');
    expect(z.path.nodes).toHaveLength(3);
    expect(z.path.nodes.every((n) => !n.in && !n.out)).toBe(true);
  });

  it('recognizeShapes: false keeps a loop as a polygon', () => {
    const r = pencilStroke(circlePoints(100, 100, 50, 50, 80, 1), { mode: 'straighten', recognizeShapes: false });
    expect(r.shape).toBe('polygon');
    expect(r.path.nodes.length).toBeGreaterThan(4);
  });

  it('a larger tolerance gives fewer nodes', () => {
    const pts = Array.from({ length: 200 }, (_, i) => ({ x: i * 2, y: 100 + Math.sin(i / 10) * 40 + jitter(i, 1.5) }));
    const fine = pencilStroke(pts, { mode: 'smooth', tolerance: 1 });
    const coarse = pencilStroke(pts, { mode: 'smooth', tolerance: 10 });
    expect(coarse.path.nodes.length).toBeLessThan(fine.path.nodes.length);
  });

  it('ellipsePathData starts at the top', () => {
    expect(ellipsePathData(0, 0, 10, 5).nodes[0].anchor).toEqual({ x: 0, y: -5 });
  });
});
