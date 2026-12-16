// Painted bone weights (roadmap 18, spec 2026-12-16-painted-weights-design): brush a skinned
// drawing's per-node bone weights instead of relying on the automatic ones. A dab changes the
// chosen bone's weight on the nodes under the brush (soft falloff) and rebalances the node's other
// bones so every row still sums to 1. Pure; the editor and agents share it.
import type { PathPoint, SkinSpec } from './types';

export type WeightPaintMode = 'add' | 'remove' | 'smooth';

const EPS = 1e-9;

/** `row` with bone `b` set to `v` (0..1) and the others scaled to share the rest. Where the others
 *  hold nothing and `v` < 1, the remainder goes to them evenly. */
export function setBoneWeight(row: readonly number[], b: number, v: number): number[] {
  const target = Math.min(1, Math.max(0, v));
  const out = row.map((w) => Math.max(0, w));
  const others = out.reduce((s, w, i) => (i === b ? s : s + w), 0);
  const rest = 1 - target;
  if (out.length === 1) return [1];
  for (let i = 0; i < out.length; i++) {
    if (i === b) out[i] = target;
    else out[i] = others > EPS ? (out[i] / others) * rest : rest / (out.length - 1);
  }
  return out;
}

/** One brush dab at local `center`: nodes within `radius` (at positions `nodes`) change bone `b`'s
 *  weight by `strength` (0..1) times a smooth falloff. `smooth` pulls each touched node toward the
 *  average of its path neighbours. Returns new weights (rows untouched by the brush are shared). */
export function paintWeightsDab(
  weights: readonly (readonly number[])[],
  nodes: readonly PathPoint[],
  b: number,
  center: PathPoint,
  radius: number,
  strength: number,
  mode: WeightPaintMode,
  closed: boolean,
): number[][] {
  const out = weights.map((r) => r as number[]);
  if (!(radius > 0) || !(strength > 0) || nodes.length !== weights.length) return out;
  const s = Math.min(1, strength);
  for (let n = 0; n < nodes.length; n++) {
    const d = Math.hypot(nodes[n].x - center.x, nodes[n].y - center.y);
    if (d >= radius) continue;
    const t = d / radius;
    const f = s * (1 - t * t) * (1 - t * t); // smooth falloff, 1 at the centre
    const row = weights[n];
    const w = row[b] ?? 0;
    let next: number;
    if (mode === 'add') next = w + f * (1 - w);
    else if (mode === 'remove') next = w - f * w;
    else {
      const prev = n > 0 ? n - 1 : closed ? nodes.length - 1 : n;
      const after = n < nodes.length - 1 ? n + 1 : closed ? 0 : n;
      const avg = ((weights[prev][b] ?? 0) + (weights[after][b] ?? 0)) / 2;
      next = w + f * (avg - w);
    }
    if (Math.abs(next - w) > EPS) out[n] = setBoneWeight(row, b, next);
  }
  return out;
}

/** Why `weights` can't replace `skin`'s, or null: one row per node, one finite non-negative
 *  weight per bone, each row summing to 1 (within 1e-3). */
export function skinWeightsProblem(skin: SkinSpec, nodeCount: number, weights: unknown): string | null {
  if (!Array.isArray(weights) || weights.length !== nodeCount) return `need ${nodeCount} rows of weights (one per node)`;
  for (let i = 0; i < weights.length; i++) {
    const r = weights[i] as unknown;
    if (!Array.isArray(r) || r.length !== skin.bones.length) return `row ${i} needs ${skin.bones.length} weights (one per bone)`;
    if (r.some((w) => typeof w !== 'number' || !Number.isFinite(w) || w < 0)) return `row ${i} has a weight that is not a number ≥ 0`;
    const sum = (r as number[]).reduce((a, w) => a + w, 0);
    if (Math.abs(sum - 1) > 1e-3) return `row ${i} sums to ${sum.toFixed(3)}, not 1`;
  }
  return null;
}
