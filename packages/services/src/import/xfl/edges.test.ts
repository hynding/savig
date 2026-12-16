import { describe, expect, it } from 'vitest';
import { decodeEdges, edgeNumber, fillLoops, segsToPath, strokeRuns, type EdgeRecord } from './edges';

describe('xfl edges', () => {
  it('reads decimal and hex twips', () => {
    expect(edgeNumber('200')).toBe(10);
    expect(edgeNumber('-40')).toBe(-2);
    expect(edgeNumber('#C8')).toBe(10);
    expect(edgeNumber('#C8.80')).toBeCloseTo(10.025);
    expect(edgeNumber('#FFFFFFD8')).toBe(-2);
  });

  it('decodes moves, lines and curves and skips selection marks', () => {
    const runs = decodeEdges('!0 0S2|200 0[400 0 400 200!1000 1000/1200 1000');
    expect(runs).toEqual([
      [{ x0: 0, y0: 0, x1: 10, y1: 0 }, { x0: 10, y0: 0, cx: 20, cy: 0, x1: 20, y1: 10 }],
      [{ x0: 50, y0: 50, x1: 60, y1: 50 }],
    ]);
  });

  it('chains the edges around a fill into a closed loop, whichever side the fill is on', () => {
    // A square: top and right have the fill on their right, bottom and left on their left.
    const e = (s: string, fill0: number, fill1: number): EdgeRecord => ({ fill0, fill1, stroke: 1, runs: decodeEdges(s) });
    const edges = [e('!0 0|200 0', 0, 1), e('!200 0|200 200', 0, 1), e('!0 200|200 200', 1, 0), e('!0 0|0 200', 1, 0)];
    const loops = fillLoops(edges).get(1)!;
    expect(loops).toHaveLength(1);
    const path = segsToPath(loops[0], true);
    expect(path.closed).toBe(true);
    expect(path.nodes.map((n) => [n.anchor.x, n.anchor.y])).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]);
    expect(strokeRuns(edges).get(1)!.length).toBeGreaterThan(0);
  });

  it('turns quadratic curves into cubic handles', () => {
    const [run] = decodeEdges('!0 0[300 0 300 300');
    const p = segsToPath(run, false);
    expect(p.nodes[0].out).toEqual({ x: 10, y: 0 });
    expect(p.nodes[1].in).toEqual({ x: 0, y: -10 });
  });
});
