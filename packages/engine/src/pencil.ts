/** Pencil tool geometry (roadmap 16, item 3.1). Turns a freehand polyline into a clean stroke path
 *  in one of three modes, like the classic Flash pencil:
 *  - `ink`: barely touched (a fine Ramer-Douglas-Peucker pass), so the line keeps its hand-drawn wobble.
 *  - `smooth`: a least-squares cubic Bézier fit (Schneider's algorithm), split at sharp corners,
 *    so a shaky curve becomes a few clean Bézier segments.
 *  - `straighten`: straight segments, and shape recognition: a closed loop that is close to an
 *    oval becomes an ellipse (or circle), three corners a triangle, four near-right corners a
 *    rectangle; an open two-point stroke snaps to 0/45/90 degrees when it is within a few degrees.
 *  Pure: the editor's Pencil tool and the `pencil_path` agent tool both call `pencilStroke`. */
import type { PathData, PathNode, PathPoint } from './types';
import { simplify } from './geom/simplify';

export type PencilMode = 'ink' | 'smooth' | 'straighten';
export const PENCIL_MODES: readonly PencilMode[] = ['ink', 'smooth', 'straighten'];

/** What the stroke became; `freehand` for ink, `curve` for smooth. */
export type PencilShape =
  | 'freehand' | 'curve' | 'line' | 'polyline' | 'polygon' | 'triangle' | 'rectangle' | 'ellipse' | 'circle';

export interface PencilOptions {
  mode: PencilMode;
  /** Pixels: the fit tolerance. Defaults per mode: ink 0.75, smooth 3, straighten 6. */
  tolerance?: number;
  /** Straighten only: snap closed loops to ovals, triangles and rectangles (default true). */
  recognizeShapes?: boolean;
}

export interface PencilStroke {
  path: PathData;
  shape: PencilShape;
}

export const PENCIL_DEFAULT_TOLERANCE: Readonly<Record<PencilMode, number>> = { ink: 0.75, smooth: 3, straighten: 6 };

/** Points closer than this are one sample. */
const DEDUPE_EPS = 0.01;
/** Mean normalised radial error under which a closed loop counts as an oval. */
const OVAL_ERROR = 0.08;
/** Ovals whose radii differ by less than this fraction become circles. */
const CIRCLE_RATIO = 0.12;
/** Rectangle corners may be this far (degrees) from 90; edges within RECT_AXIS_SNAP of the axes snap level. */
const RECT_ANGLE = 18;
const RECT_AXIS_SNAP = 8;
/** Open straight lines within this many degrees of a multiple of 45 snap to it. */
const LINE_SNAP = 6;
/** Turning angle (degrees) that makes a polygon vertex a real corner, not noise. */
const MIN_CORNER_TURN = 20;
/** Smooth mode: a turn sharper than this (degrees), measured over a short arc, splits the fit. */
const SMOOTH_CORNER_TURN = 75;
/** Bézier circle handle length factor. */
const KAPPA = 0.5522847498;

interface V { x: number; y: number }
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: V, k: number): V => ({ x: a.x * k, y: a.y * k });
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
const len = (a: V): number => Math.hypot(a.x, a.y);
const dist = (a: V, b: V): number => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (a: V): V => {
  const l = len(a);
  return l > 0 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
};
const round = (n: number): number => Math.round(n * 1000) / 1000;
const pt = (p: V): PathPoint => ({ x: round(p.x), y: round(p.y) });

function dedupe(points: readonly V[]): V[] {
  const out: V[] = [];
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const last = out[out.length - 1];
    if (!last || dist(p, last) > DEDUPE_EPS) out.push({ x: p.x, y: p.y });
  }
  return out;
}

function arcLength(points: readonly V[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
  return total;
}

/** A stroke counts as closed when it ends near where it started, relative to its length. */
function isClosedLoop(points: readonly V[], length: number): boolean {
  if (points.length < 4 || length < 24) return false;
  return dist(points[0], points[points.length - 1]) <= Math.max(8, length * 0.08);
}

function polyline(points: readonly V[], closed: boolean): PathData {
  return { nodes: points.map((p) => ({ anchor: pt(p) })), closed };
}

/** Turning angle at b (degrees, 0 = straight on). */
function turn(a: V, b: V, c: V): number {
  const u = norm(sub(b, a));
  const v = norm(sub(c, b));
  const cos = Math.max(-1, Math.min(1, dot(u, v)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Freehand line in `mode`. Fewer than two distinct points give an empty path. */
export function pencilStroke(points: readonly PathPoint[], opts: PencilOptions): PencilStroke {
  const mode: PencilMode = PENCIL_MODES.includes(opts.mode) ? opts.mode : 'smooth';
  const raw = opts.tolerance;
  const tol = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : PENCIL_DEFAULT_TOLERANCE[mode];
  const pts = dedupe(points);
  if (pts.length < 2) return { path: { nodes: [], closed: false }, shape: mode === 'smooth' ? 'curve' : mode === 'ink' ? 'freehand' : 'line' };
  const length = arcLength(pts);
  const closed = isClosedLoop(pts, length);
  if (mode === 'ink') return { path: inkPath(pts, tol, closed), shape: 'freehand' };
  if (mode === 'smooth') return { path: smoothPath(pts, tol, closed), shape: 'curve' };
  return straighten(pts, tol, closed, opts.recognizeShapes !== false);
}

/** Re-fit an existing polyline (Modify › Shape, roadmap 19): `curve` fits Béziers at `tol`
 *  (splitting at turns sharper than `cornerTurn` degrees, Infinity = none; `relaxPasses` of
 *  smoothing first); `straight` straightens like the pencil, `recognize` snapping loops to
 *  ovals, triangles and rectangles. A closed polyline ends back on its first point. */
export function refitPolyline(
  points: readonly PathPoint[],
  closed: boolean,
  opts: { mode: 'curve'; tol: number; cornerTurn?: number; relaxPasses?: number } | { mode: 'straight'; tol: number; recognize?: boolean },
): PathData {
  const pts = dedupe(points);
  if (closed && pts.length > 1 && dist(pts[0], pts[pts.length - 1]) > DEDUPE_EPS) pts.push({ ...pts[0] });
  if (pts.length < 2) return { nodes: [], closed: false };
  if (opts.mode === 'straight') return straighten(pts, opts.tol, closed && pts.length >= 4, opts.recognize !== false).path;
  return smoothPath(pts, opts.tol, closed && pts.length >= 4, opts.cornerTurn ?? SMOOTH_CORNER_TURN, opts.relaxPasses ?? 4);
}

// ---------------------------------------------------------------- ink

function inkPath(pts: V[], tol: number, closed: boolean): PathData {
  const kept = simplify(pts, tol);
  if (closed && kept.length > 3) return polyline(kept.slice(0, -1), true);
  return polyline(kept, false);
}

// ---------------------------------------------------------------- smooth (Schneider fit)

type Bezier = [V, V, V, V];

function bezierAt(b: Bezier, t: number): V {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const c1 = 3 * mt * mt * t;
  const c2 = 3 * mt * t * t;
  const d = t * t * t;
  return { x: a * b[0].x + c1 * b[1].x + c2 * b[2].x + d * b[3].x, y: a * b[0].y + c1 * b[1].y + c2 * b[2].y + d * b[3].y };
}

function bezierD1(b: Bezier, t: number): V {
  const mt = 1 - t;
  return add(add(mul(sub(b[1], b[0]), 3 * mt * mt), mul(sub(b[2], b[1]), 6 * mt * t)), mul(sub(b[3], b[2]), 3 * t * t));
}

function bezierD2(b: Bezier, t: number): V {
  return add(mul(add(sub(b[2], mul(b[1], 2)), b[0]), 6 * (1 - t)), mul(add(sub(b[3], mul(b[2], 2)), b[1]), 6 * t));
}

function chordParams(pts: V[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]));
  const total = u[u.length - 1];
  return total > 0 ? u.map((x) => x / total) : u.map((_, i) => i / Math.max(1, pts.length - 1));
}

function generateBezier(pts: V[], u: number[], t1: V, t2: V): Bezier {
  const first = pts[0];
  const last = pts[pts.length - 1];
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i];
    const mt = 1 - t;
    const b0 = mt * mt * mt;
    const b1 = 3 * mt * mt * t;
    const b2 = 3 * mt * t * t;
    const b3 = t * t * t;
    const a1 = mul(t1, b1);
    const a2 = mul(t2, b2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const tmp = sub(pts[i], add(mul(first, b0 + b1), mul(last, b2 + b3)));
    x0 += dot(a1, tmp);
    x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  const segLen = dist(first, last);
  const eps = 1e-6 * segLen;
  let alpha1 = 0;
  let alpha2 = 0;
  if (Math.abs(det) > 1e-12) {
    alpha1 = (x0 * c11 - x1 * c01) / det;
    alpha2 = (c00 * x1 - c01 * x0) / det;
  }
  // Degenerate, backwards, crossing or runaway handles: fall back to the Wu/Barsky heuristic
  // (a third of the chord). Handles longer than the chord itself only ever make loops and spikes.
  const line = sub(last, first);
  const crossing = dot(mul(t1, alpha1), line) - dot(mul(t2, alpha2), line) > segLen * segLen;
  if (!(alpha1 > eps) || !(alpha2 > eps) || crossing || alpha1 > segLen || alpha2 > segLen) {
    alpha1 = alpha2 = segLen / 3;
  }
  return [first, add(first, mul(t1, alpha1)), add(last, mul(t2, alpha2)), last];
}

function maxError(pts: V[], b: Bezier, u: number[]): { err: number; split: number } {
  let err = 0;
  let split = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(bezierAt(b, u[i]), pts[i]);
    if (d > err) {
      err = d;
      split = i;
    }
  }
  return { err, split };
}

function reparameterize(pts: V[], b: Bezier, u: number[]): number[] {
  return u.map((t, i) => {
    const d = sub(bezierAt(b, t), pts[i]);
    const d1 = bezierD1(b, t);
    const d2 = bezierD2(b, t);
    const den = dot(d1, d1) + dot(d, d2);
    if (Math.abs(den) < 1e-12) return t;
    const next = t - dot(d, d1) / den;
    return Number.isFinite(next) ? Math.max(0, Math.min(1, next)) : t;
  });
}

function fitCubic(pts: V[], t1: V, t2: V, tol: number, depth: number, out: Bezier[]): void {
  if (pts.length === 2) {
    const d = dist(pts[0], pts[1]) / 3;
    out.push([pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]]);
    return;
  }
  let u = chordParams(pts);
  let b = generateBezier(pts, u, t1, t2);
  let { err, split } = maxError(pts, b, u);
  if (err <= tol) {
    out.push(b);
    return;
  }
  if (err <= tol * 4) {
    for (let k = 0; k < 6; k++) {
      u = reparameterize(pts, b, u);
      b = generateBezier(pts, u, t1, t2);
      ({ err, split } = maxError(pts, b, u));
      if (err <= tol) {
        out.push(b);
        return;
      }
    }
  }
  if (depth > 24) {
    out.push(b);
    return;
  }
  split = Math.max(1, Math.min(pts.length - 2, split));
  let centre = norm(sub(pts[split - 1], pts[split + 1]));
  if (len(centre) === 0) centre = norm(sub(pts[split - 1], pts[split]));
  fitCubic(pts.slice(0, split + 1), t1, centre, tol, depth + 1, out);
  fitCubic(pts.slice(split), mul(centre, -1), t2, tol, depth + 1, out);
}

/** Unit tangent leaving pts[i] in direction `dir` (+1 forward, -1 back), measured over `reach` px
 *  of arc so single-pixel jitter doesn't swing it. */
function tangentAt(pts: V[], i: number, dir: 1 | -1, reach: number): V {
  const p = pts[i];
  let j = i + dir;
  let best = pts[j] ?? p;
  while (j >= 0 && j < pts.length) {
    best = pts[j];
    if (dist(best, p) >= reach) break;
    j += dir;
  }
  return norm(sub(best, p));
}

/** Indices of sharp corners (always including both ends), found by the turning angle across a
 *  short arc either side, with non-maximum suppression. */
function cornerIndices(pts: V[], reach: number, threshold = SMOOTH_CORNER_TURN): number[] {
  const n = pts.length;
  const turns: number[] = pts.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const back = tangentAt(pts, i, -1, reach);
    const fwd = tangentAt(pts, i, 1, reach);
    if (len(back) === 0 || len(fwd) === 0) return 0;
    const cos = Math.max(-1, Math.min(1, -dot(back, fwd)));
    return (Math.acos(cos) * 180) / Math.PI;
  });
  const out = [0];
  for (let i = 1; i < n - 1; i++) {
    if (turns[i] < threshold) continue;
    // Local maximum inside the reach window.
    let isMax = true;
    for (let j = i - 1; j >= 0 && dist(pts[j], pts[i]) < reach; j--) if (turns[j] > turns[i]) isMax = false;
    for (let j = i + 1; j < n && dist(pts[j], pts[i]) < reach; j++) if (turns[j] >= turns[i]) isMax = false;
    if (!isMax) continue;
    if (dist(pts[i], pts[out[out.length - 1]]) < reach) continue;
    out.push(i);
  }
  if (out[out.length - 1] !== n - 1) out.push(n - 1);
  return out;
}

function beziersToPath(segs: Bezier[], closed: boolean): PathData {
  if (segs.length === 0) return { nodes: [], closed: false };
  const nodes: PathNode[] = segs.map((s, i) => {
    const node: PathNode = { anchor: pt(s[0]), out: pt(sub(s[1], s[0])) };
    const prev = segs[i - 1];
    if (prev) node.in = pt(sub(prev[2], prev[3]));
    return node;
  });
  const lastSeg = segs[segs.length - 1];
  if (closed) {
    nodes[0].in = pt(sub(lastSeg[2], lastSeg[3]));
  } else {
    nodes.push({ anchor: pt(lastSeg[3]), in: pt(sub(lastSeg[2], lastSeg[3])) });
  }
  return { nodes, closed };
}

/** Laplacian smoothing of a run's interior points (ends fixed): takes the hand tremor out before
 *  the fit so the curves follow the stroke, not its jitter. */
function relax(run: V[], passes: number): V[] {
  let cur = run;
  for (let k = 0; k < passes; k++) {
    cur = cur.map((p, i) =>
      i === 0 || i === cur.length - 1
        ? p
        : { x: (cur[i - 1].x + 2 * p.x + cur[i + 1].x) / 4, y: (cur[i - 1].y + 2 * p.y + cur[i + 1].y) / 4 },
    );
  }
  return cur;
}

/** Resample a polyline at a fixed spacing (ends kept), so smoothing works the same however fast
 *  the pointer moved. */
function resample(pts: V[], step: number): V[] {
  const out: V[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = dist(a, b);
    let t = step - carry;
    while (t <= d) {
      out.push({ x: a.x + ((b.x - a.x) * t) / d, y: a.y + ((b.y - a.y) * t) / d });
      t += step;
    }
    carry = d - (t - step);
  }
  const end = pts[pts.length - 1];
  if (dist(out[out.length - 1], end) > step * 0.25) out.push(end);
  else out[out.length - 1] = end;
  return out;
}

function smoothPath(input: V[], tol: number, closed: boolean, cornerTurn = SMOOTH_CORNER_TURN, relaxPasses = 4): PathData {
  let pts = resample(input, Math.max(1, tol / 2));
  if (pts.length < 2) return { nodes: [], closed: false };
  if (closed) pts = [...pts.slice(0, -1), pts[0]];
  const reach = Math.max(6, tol * 2.5);
  // Find the corners, then relax each corner-to-corner
  // run on its own so the corners stay sharp.
  const corners = cornerIndices(pts, reach, cornerTurn);
  const relaxed: V[] = [...pts];
  for (let c = 0; c + 1 < corners.length; c++) {
    const run = relax(pts.slice(corners[c], corners[c + 1] + 1), relaxPasses);
    for (let i = 0; i < run.length; i++) relaxed[corners[c] + i] = run[i];
  }
  pts = relaxed;
  const segs: Bezier[] = [];
  for (let c = 0; c + 1 < corners.length; c++) {
    const run = pts.slice(corners[c], corners[c + 1] + 1);
    if (run.length < 2) continue;
    const startIdx = corners[c];
    const endIdx = corners[c + 1];
    let t1 = tangentAt(pts, startIdx, 1, reach);
    let t2 = tangentAt(pts, endIdx, -1, reach);
    // A closed loop with no corner at the seam joins smoothly there.
    if (closed && corners.length === 2) {
      const seam = norm(sub(pts[1] ?? pts[0], pts[pts.length - 2] ?? pts[0]));
      if (len(seam) > 0) {
        t1 = seam;
        t2 = mul(seam, -1);
      }
    }
    if (len(t1) === 0) t1 = norm(sub(run[run.length - 1], run[0]));
    if (len(t2) === 0) t2 = norm(sub(run[0], run[run.length - 1]));
    fitCubic(run, t1, t2, tol, 0, segs);
  }
  return beziersToPath(segs, closed && segs.length > 1);
}

// ---------------------------------------------------------------- straighten

function snapLine(a: V, b: V): [V, V] {
  const d = sub(b, a);
  const l = len(d);
  const ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  const snapped = Math.round(ang / 45) * 45;
  if (Math.abs(ang - snapped) > LINE_SNAP) return [a, b];
  const r = (snapped * Math.PI) / 180;
  return [a, { x: a.x + Math.cos(r) * l, y: a.y + Math.sin(r) * l }];
}

/** Corners of a closed loop: RDP from the point farthest from the start, both ways round, then
 *  drop vertices that barely turn. */
function loopCorners(pts: V[], tol: number): V[] {
  const loop = dist(pts[0], pts[pts.length - 1]) < DEDUPE_EPS * 10 ? pts.slice(0, -1) : pts.slice();
  if (loop.length < 3) return loop;
  let far = 0;
  for (let i = 1; i < loop.length; i++) if (dist(loop[i], loop[0]) > dist(loop[far], loop[0])) far = i;
  const a = simplify(loop.slice(0, far + 1), tol);
  const b = simplify([...loop.slice(far), loop[0]], tol);
  let verts = [...a.slice(0, -1), ...b.slice(0, -1)];
  // Iteratively drop the flattest vertex while one turns less than MIN_CORNER_TURN or sits on top of a neighbour.
  for (let guard = 0; guard < 200 && verts.length > 3; guard++) {
    let worst = -1;
    let worstTurn = Infinity;
    for (let i = 0; i < verts.length; i++) {
      const prev = verts[(i - 1 + verts.length) % verts.length];
      const next = verts[(i + 1) % verts.length];
      const t = dist(prev, verts[i]) < tol || dist(next, verts[i]) < tol ? 0 : turn(prev, verts[i], next);
      if (t < worstTurn) {
        worstTurn = t;
        worst = i;
      }
    }
    if (worstTurn >= MIN_CORNER_TURN) break;
    verts = verts.filter((_, i) => i !== worst);
  }
  return verts;
}

function ovalFit(pts: V[]): { cx: number; cy: number; rx: number; ry: number; err: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const rx = (maxX - minX) / 2;
  const ry = (maxY - minY) / 2;
  if (rx < 2 || ry < 2) return null;
  const cx = minX + rx;
  const cy = minY + ry;
  // Mean radial error, weighted by arc length so dense samples in a slow part don't dominate.
  let err = 0;
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const w = dist(pts[i], pts[i - 1]);
    const m = { x: (pts[i].x + pts[i - 1].x) / 2, y: (pts[i].y + pts[i - 1].y) / 2 };
    err += Math.abs(Math.hypot((m.x - cx) / rx, (m.y - cy) / ry) - 1) * w;
    total += w;
  }
  return total > 0 ? { cx, cy, rx, ry, err: err / total } : null;
}

/** Four-node Bézier ellipse, starting at the top, clockwise in screen space. */
export function ellipsePathData(cx: number, cy: number, rx: number, ry: number): PathData {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return {
    closed: true,
    nodes: [
      { anchor: pt({ x: cx, y: cy - ry }), in: pt({ x: -kx, y: 0 }), out: pt({ x: kx, y: 0 }) },
      { anchor: pt({ x: cx + rx, y: cy }), in: pt({ x: 0, y: -ky }), out: pt({ x: 0, y: ky }) },
      { anchor: pt({ x: cx, y: cy + ry }), in: pt({ x: kx, y: 0 }), out: pt({ x: -kx, y: 0 }) },
      { anchor: pt({ x: cx - rx, y: cy }), in: pt({ x: 0, y: ky }), out: pt({ x: 0, y: -ky }) },
    ],
  };
}

function rectangleFrom(verts: V[]): V[] | null {
  for (let i = 0; i < 4; i++) {
    const t = turn(verts[(i + 3) % 4], verts[i], verts[(i + 1) % 4]);
    if (Math.abs(t - 90) > RECT_ANGLE) return null;
  }
  // Average edge direction modulo 90 degrees (angle x4 on the unit circle).
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < 4; i++) {
    const d = sub(verts[(i + 1) % 4], verts[i]);
    const a = Math.atan2(d.y, d.x) * 4;
    const w = len(d);
    sx += Math.cos(a) * w;
    sy += Math.sin(a) * w;
  }
  let theta = Math.atan2(sy, sx) / 4;
  if (Math.abs((theta * 180) / Math.PI) <= RECT_AXIS_SNAP) theta = 0;
  const ux = { x: Math.cos(theta), y: Math.sin(theta) };
  const uy = { x: -Math.sin(theta), y: Math.cos(theta) };
  let a0 = Infinity;
  let a1 = -Infinity;
  let b0 = Infinity;
  let b1 = -Infinity;
  for (const v of verts) {
    const a = dot(v, ux);
    const b = dot(v, uy);
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    b0 = Math.min(b0, b);
    b1 = Math.max(b1, b);
  }
  const at = (a: number, b: number): V => add(mul(ux, a), mul(uy, b));
  return [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)];
}

function straighten(pts: V[], tol: number, closed: boolean, recognize: boolean): PencilStroke {
  if (closed) {
    if (recognize) {
      const oval = ovalFit(pts);
      const corners = loopCorners(pts, tol);
      if (oval && oval.err <= OVAL_ERROR && corners.length > 4) {
        if (Math.abs(oval.rx - oval.ry) / Math.max(oval.rx, oval.ry) <= CIRCLE_RATIO) {
          const r = (oval.rx + oval.ry) / 2;
          return { path: ellipsePathData(oval.cx, oval.cy, r, r), shape: 'circle' };
        }
        return { path: ellipsePathData(oval.cx, oval.cy, oval.rx, oval.ry), shape: 'ellipse' };
      }
      if (corners.length === 3) return { path: polyline(corners, true), shape: 'triangle' };
      if (corners.length === 4) {
        const rect = rectangleFrom(corners);
        if (rect) return { path: polyline(rect, true), shape: 'rectangle' };
      }
      if (corners.length >= 3) return { path: polyline(corners, true), shape: 'polygon' };
    } else {
      const corners = loopCorners(pts, tol);
      if (corners.length >= 3) return { path: polyline(corners, true), shape: 'polygon' };
    }
  }
  const kept = simplify(pts, tol);
  if (kept.length <= 2) {
    const [a, b] = recognize ? snapLine(kept[0], kept[kept.length - 1]) : [kept[0], kept[kept.length - 1]];
    return { path: polyline([a, b], false), shape: 'line' };
  }
  return { path: polyline(kept, false), shape: 'polyline' };
}
