import { describe, expect, it } from 'vitest';
import { numericChannel } from './lottie';

/** The frame-by-frame key reduction numericChannel used before it tracked slope ranges: a frame is
 *  kept when the segment from the last kept frame can no longer cover every frame in between. */
function reference(values: number[][], eps = 1e-3) {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const v = values.map((x) => x.map(round));
  const dims = v[0].length;
  if (v.every((x) => x.every((n, i) => Math.abs(n - v[0][i]) <= eps))) return null;
  const kept = [0];
  let start = 0;
  for (let j = 2; j < v.length; j++) {
    let ok = true;
    for (let i = start + 1; i < j && ok; i++) {
      const t = (i - start) / (j - start);
      for (let d = 0; d < dims; d++) if (Math.abs(v[start][d] + (v[j][d] - v[start][d]) * t - v[i][d]) > eps) { ok = false; break; }
    }
    if (!ok) { kept.push(j - 1); start = j - 1; }
  }
  kept.push(v.length - 1);
  return kept;
}

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('numericChannel keys', () => {
  it('keeps exactly the frames the frame-by-frame check kept, on held, linear, eased and noisy series', () => {
    const rand = rng(7);
    for (let trial = 0; trial < 300; trial++) {
      const dims = 1 + (trial % 3);
      const n = 2 + Math.floor(rand() * 120);
      const kind = trial % 5;
      const values: number[][] = [];
      let x = Array.from({ length: dims }, () => rand() * 100);
      for (let f = 0; f < n; f++) {
        if (kind === 0) x = x.map((c) => (rand() < 0.1 ? c + rand() * 10 : c)); // holds and jumps
        else if (kind === 1) x = x.map((c, d) => c + 0.5 * (d + 1)); // linear
        else if (kind === 2) x = x.map((c) => c + Math.sin(f / 7) * 3); // eased
        else if (kind === 3) x = x.map((c) => c + (rand() - 0.5) * 0.004); // noise near eps
        else x = x.map((c) => c + 0.001 * Math.floor(rand() * 3)); // steps of exactly eps
        values.push(x.slice());
      }
      const expected = reference(values);
      const got = numericChannel(values);
      if (expected === null) expect(got.a).toBe(0);
      else expect((got.k as { t: number }[]).map((k) => k.t)).toEqual(expected);
    }
  });
});
