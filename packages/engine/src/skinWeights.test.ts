import { describe, it, expect } from 'vitest';
import { paintWeightsDab, setBoneWeight, skinWeightsProblem } from './skinWeights';

const sum = (r: number[]) => r.reduce((a, b) => a + b, 0);

describe('setBoneWeight', () => {
  it('rebalances the other bones proportionally, or evenly when they hold nothing', () => {
    expect(setBoneWeight([0.5, 0.25, 0.25], 0, 0.8)).toEqual([0.8, 0.1, 0.1].map((v) => expect.closeTo(v, 9)) as never);
    expect(setBoneWeight([1, 0, 0], 0, 0.4)).toEqual([0.4, 0.3, 0.3].map((v) => expect.closeTo(v, 9)) as never);
    expect(setBoneWeight([1], 0, 0.2)).toEqual([1]);
  });
});

describe('paintWeightsDab', () => {
  const nodes = [0, 10, 20, 30, 40].map((x) => ({ x, y: 0 }));
  const w = nodes.map(() => [1, 0]);

  it('add raises the bone near the centre most and leaves far nodes alone', () => {
    const out = paintWeightsDab(w, nodes, 1, { x: 0, y: 0 }, 15, 1, 'add', false);
    expect(out[0][1]).toBeCloseTo(1);
    expect(out[1][1]).toBeGreaterThan(0);
    expect(out[1][1]).toBeLessThan(1);
    expect(out[3]).toBe(w[3]);
    for (const r of out) expect(sum(r)).toBeCloseTo(1);
  });
  it('remove lowers it; smooth pulls toward the neighbours', () => {
    const half = nodes.map(() => [0.5, 0.5]);
    const less = paintWeightsDab(half, nodes, 1, { x: 20, y: 0 }, 5, 0.5, 'remove', false);
    expect(less[2][1]).toBeCloseTo(0.25);
    const spike = nodes.map((_n, i) => (i === 2 ? [0, 1] : [1, 0]));
    const smoothed = paintWeightsDab(spike, nodes, 1, { x: 20, y: 0 }, 5, 1, 'smooth', false);
    expect(smoothed[2][1]).toBeCloseTo(0);
  });
});

describe('skinWeightsProblem', () => {
  const skin = { bones: ['a', 'b'], binds: [], weights: [] };
  it('checks shape and sums', () => {
    expect(skinWeightsProblem(skin, 2, [[1, 0], [0.5, 0.5]])).toBeNull();
    expect(skinWeightsProblem(skin, 2, [[1, 0]])).toMatch(/2 rows/);
    expect(skinWeightsProblem(skin, 1, [[1]])).toMatch(/2 weights/);
    expect(skinWeightsProblem(skin, 1, [[0.5, 0.2]])).toMatch(/sums to 0.700/);
    expect(skinWeightsProblem(skin, 1, [[-1, 2]])).toMatch(/≥ 0/);
  });
});
