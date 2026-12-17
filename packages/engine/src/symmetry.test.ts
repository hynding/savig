import { describe, expect, it } from 'vitest';
import { isSymmetryMode, symmetryCopyCount, symmetryGuideLines, symmetryMaps, symmetryStrokes } from './symmetry';

const r6 = (v: number) => Math.round(v * 1e6) / 1e6 || 0;
const round = (p: { x: number; y: number }) => ({ x: r6(p.x), y: r6(p.y) });

describe('symmetry copies', () => {
  it('mirror reflects across a vertical line by default, and any angle', () => {
    const [a, b] = symmetryMaps({ mode: 'mirror', cx: 100, cy: 50 });
    expect(round(a({ x: 120, y: 10 }))).toEqual({ x: 120, y: 10 });
    expect(round(b({ x: 120, y: 10 }))).toEqual({ x: 80, y: 10 });
    const [, h] = symmetryMaps({ mode: 'mirror', cx: 100, cy: 50, angle: 0 });
    expect(round(h({ x: 120, y: 10 }))).toEqual({ x: 120, y: 90 });
    const [, d] = symmetryMaps({ mode: 'mirror', cx: 0, cy: 0, angle: 45 });
    expect(round(d({ x: 1, y: 0 }))).toEqual({ x: 0, y: 1 });
  });

  it('rotate turns N copies about the centre', () => {
    const maps = symmetryMaps({ mode: 'rotate', cx: 0, cy: 0, copies: 4 });
    expect(maps.map((m) => round(m({ x: 10, y: 0 })))).toEqual([
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: -10, y: 0 },
      { x: 0, y: -10 },
    ]);
  });

  it('kaleidoscope pairs each turn with its mirror image', () => {
    expect(symmetryCopyCount({ mode: 'kaleidoscope', cx: 0, cy: 0, copies: 3 })).toBe(6);
    const pts = symmetryMaps({ mode: 'kaleidoscope', cx: 0, cy: 0, copies: 2 }).map((m) => round(m({ x: 10, y: 1 })));
    expect(pts).toEqual([
      { x: 10, y: 1 },
      { x: -10, y: 1 },
      { x: -10, y: -1 },
      { x: 10, y: -1 },
    ]);
  });

  it('clamps copies and carries extra fields', () => {
    expect(symmetryCopyCount({ mode: 'rotate', cx: 0, cy: 0, copies: 100 })).toBe(24);
    expect(symmetryCopyCount({ mode: 'rotate', cx: 0, cy: 0, copies: 1 })).toBe(2);
    expect(symmetryCopyCount({ mode: 'rotate', cx: 0, cy: 0 })).toBe(6);
    const strokes = symmetryStrokes([{ x: 1, y: 0, pressure: 0.3 }], { mode: 'mirror', cx: 0, cy: 0 });
    expect(strokes[1][0].pressure).toBe(0.3);
    expect(isSymmetryMode('rotate')).toBe(true);
    expect(isSymmetryMode('grid')).toBe(false);
  });

  it('guide lines: one mirror line, N spokes', () => {
    expect(symmetryGuideLines({ mode: 'mirror', cx: 50, cy: 50 }, 100, 100)).toHaveLength(1);
    expect(symmetryGuideLines({ mode: 'rotate', cx: 50, cy: 50, copies: 5 }, 100, 100)).toHaveLength(5);
  });
});
