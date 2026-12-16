/** Modify › Shape (roadmap 19, spec 2026-12-16-modify-shape-design): Smooth, Straighten,
 *  Optimize Curves and Expand Fill / Inset for vector paths, like Animate's commands of the same
 *  names. Pure: the editor's Modify › Shape commands and the agent builders in @savig/core both
 *  go through `computeShapeModifyEffect`, so the two can't drift.
 *
 *  - Smooth rounds corners and evens out wobbles (Laplacian smoothing with the fill's area kept,
 *    then a Bézier re-fit). Applying it again smooths more.
 *  - Straighten turns curves into straight runs; closed loops that are nearly an oval, triangle
 *    or rectangle snap to that shape (the Pencil's Straighten mode, run on the existing path).
 *  - Optimize Curves re-fits the path with fewer nodes; `amount` 0..100 trades accuracy for
 *    fewer curves.
 *  - Expand Fill grows (distance > 0) or insets (distance < 0) a closed fill by a distance in
 *    Stage pixels. The result can split into pieces or gain holes; they become compound rings. */
import type { PathData, PathPoint, Project, SceneObject, VectorAsset } from './types';
import { flattenPath } from './geom/arcLength';
import { simplify } from './geom/simplify';
import { pc, ringArea } from './geom/boolean';
import { pathBounds } from './path';
import { refitPolyline } from './pencil';
import { PRIMITIVE_PROPERTIES, newId } from './project';
import { sampleObject } from './sample';

export type ShapeModifyOp =
  | { kind: 'smooth'; strength?: number }
  | { kind: 'straighten'; strength?: number; recognizeShapes?: boolean }
  | { kind: 'optimize'; amount?: number }
  | { kind: 'expand'; distance: number };

export type ShapeModifyKind = ShapeModifyOp['kind'];
export const SHAPE_MODIFY_KINDS: readonly ShapeModifyKind[] = ['smooth', 'straighten', 'optimize', 'expand'];

/** Optimize Curves default strength (Animate's dialog opens at 50 too). */
export const DEFAULT_OPTIMIZE_AMOUNT = 50;
/** Expand Fill limit either way, Stage pixels. */
export const MAX_EXPAND_DISTANCE = 1000;

type Pair = [number, number];
type PcRing = Pair[];
type PcPolygon = PcRing[];
type PcMultiPolygon = PcPolygon[];

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
const finite = (n: unknown, fallback: number): number => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);

function pathSize(path: PathData): number {
  const b = pathBounds(path);
  return Math.max(1, Math.hypot(b.width, b.height));
}

/** The rendered curve as a polyline; a closed path's list ends back on its first point. */
function polylineOf(path: PathData): PathPoint[] {
  return flattenPath(path).pts.map((p) => ({ x: p.x, y: p.y }));
}

/** Evenly spaced samples along a polyline (ends kept). */
function resample(pts: PathPoint[], step: number): PathPoint[] {
  const out: PathPoint[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d === 0) continue;
    let t = step - carry;
    while (t <= d) {
      out.push({ x: a.x + ((b.x - a.x) * t) / d, y: a.y + ((b.y - a.y) * t) / d });
      t += step;
    }
    carry = d - (t - step);
  }
  const end = pts[pts.length - 1];
  const last = out[out.length - 1];
  if (Math.hypot(end.x - last.x, end.y - last.y) > step * 0.25) out.push(end);
  else out[out.length - 1] = end;
  return out;
}

/** Laplacian smoothing (each point moves halfway to its neighbours' midpoint). Closed rings
 *  wrap around and are scaled back to their old area about the centroid, so smoothing doesn't
 *  shrink a fill; open runs keep their end points. */
function relaxRun(pts: PathPoint[], closed: boolean, passes: number): PathPoint[] {
  const ring = closed ? pts.slice(0, -1) : pts.slice();
  const n = ring.length;
  if (n < 3) return pts;
  let cur = ring;
  for (let k = 0; k < passes; k++) {
    cur = cur.map((p, i) => {
      if (!closed && (i === 0 || i === n - 1)) return p;
      const a = cur[(i - 1 + n) % n];
      const b = cur[(i + 1) % n];
      return { x: p.x * 0.5 + (a.x + b.x) * 0.25, y: p.y * 0.5 + (a.y + b.y) * 0.25 };
    });
  }
  if (!closed) return cur;
  const before = Math.abs(ringArea(ring));
  const after = Math.abs(ringArea(cur));
  if (before > 1e-9 && after > 1e-9) {
    const k = Math.sqrt(before / after);
    const cx = cur.reduce((t, p) => t + p.x, 0) / n;
    const cy = cur.reduce((t, p) => t + p.y, 0) / n;
    cur = cur.map((p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k }));
  }
  return [...cur, cur[0]];
}

/** Keep the input's open/closed state: re-fits of closed loops come back closed. */
function keepClosed(next: PathData, closed: boolean): PathData {
  if (next.nodes.length < 2) return next;
  if (closed && next.nodes.length >= 3) return { ...next, closed: true };
  return next;
}

/** Smooth one path. `strength` (default 1, up to 10) scales how much each pass evens out. */
export function smoothPathData(path: PathData, strength = 1): PathData {
  if (path.nodes.length < 2) return path;
  const s = clamp(finite(strength, 1), 0.1, 10);
  const size = pathSize(path);
  const pts = resample(polylineOf(path), Math.max(0.5, size / 40));
  if (pts.length < 3) return path;
  const smoothed = relaxRun(pts, path.closed, Math.max(1, Math.round(30 * s)));
  const next = refitPolyline(smoothed, path.closed, { mode: 'curve', tol: Math.max(0.25, size * 0.006), cornerTurn: Infinity, relaxPasses: 0 });
  return next.nodes.length >= 2 ? keepClosed(next, path.closed) : path;
}

/** Straighten one path. `strength` (default 1, up to 10) widens what counts as straight. */
export function straightenPathData(path: PathData, strength = 1, recognizeShapes = true): PathData {
  if (path.nodes.length < 2) return path;
  const s = clamp(finite(strength, 1), 0.1, 10);
  const size = pathSize(path);
  const next = refitPolyline(polylineOf(path), path.closed, { mode: 'straight', tol: Math.max(1, size * 0.02 * s), recognize: recognizeShapes });
  return next.nodes.length >= 2 ? keepClosed(next, path.closed) : path;
}

/** Optimize Curves: the same outline with fewer nodes. `amount` 0..100 (default 50). */
export function optimizePathData(path: PathData, amount = DEFAULT_OPTIMIZE_AMOUNT): PathData {
  if (path.nodes.length < 3) return path;
  const a = clamp(finite(amount, DEFAULT_OPTIMIZE_AMOUNT), 0, 100);
  const size = pathSize(path);
  const tol = Math.max(0.1, size * (0.001 + 0.02 * (a / 100)));
  const next = refitPolyline(polylineOf(path), path.closed, { mode: 'curve', tol, relaxPasses: 0 });
  // Never trade up: a re-fit that needs more nodes than the original keeps the original.
  if (next.nodes.length < 2 || next.nodes.length > path.nodes.length) return path;
  return keepClosed(next, path.closed);
}

function toPcRing(ring: PathPoint[]): PcRing {
  const out: PcRing = ring.map((p): Pair => [p.x, p.y]);
  if (ring.length > 0) out.push([ring[0].x, ring[0].y]);
  return out;
}

/** A region (rings under the even-odd rule) as one polygon-clipping multipolygon. */
function regionOf(rings: PathPoint[][]): PcMultiPolygon {
  const polys: PcPolygon[] = rings.filter((r) => r.length >= 3).map((r) => [toPcRing(r)]);
  if (polys.length === 0) return [];
  return polys.length === 1 ? pc.union(polys[0]) : pc.xor(polys[0], ...polys.slice(1));
}

const DISC_STEPS = 24;

/** A polygonal disc, slightly larger than the circle so the offset never falls short. */
function discRing(c: PathPoint, r: number): PcRing {
  const k = r / Math.cos(Math.PI / DISC_STEPS);
  const pts: PathPoint[] = [];
  for (let i = 0; i < DISC_STEPS; i++) {
    const a = (i / DISC_STEPS) * Math.PI * 2;
    pts.push({ x: c.x + Math.cos(a) * k, y: c.y + Math.sin(a) * k });
  }
  return toPcRing(pts);
}

/** Closed outline points of a closed path (no repeated last point). */
function ringPoints(path: PathData): PathPoint[] {
  const pts = polylineOf(path);
  if (pts.length > 1) {
    const f = pts[0];
    const l = pts[pts.length - 1];
    if (Math.abs(f.x - l.x) < 1e-9 && Math.abs(f.y - l.y) < 1e-9) pts.pop();
  }
  return pts;
}

/** Expand (distance > 0) or inset (distance < 0) the fill of closed `rings` (path first, then
 *  compound rings; filled even-odd). Returns the new rings largest first, curves re-fitted; []
 *  when an inset eats the whole shape. */
export function expandFillRings(rings: PathData[], distance: number): PathData[] {
  const d = clamp(finite(distance, 0), -MAX_EXPAND_DISTANCE, MAX_EXPAND_DISTANCE);
  const closed = rings.filter((r) => r.closed && r.nodes.length >= 2);
  if (closed.length === 0) return [];
  if (d === 0) return closed;
  const base = regionOf(closed.map(ringPoints));
  if (base.length === 0) return [];
  // The band within |d| of every edge: the union of a rectangle along each edge and a disc at
  // each vertex (a Minkowski sum with a disc), which stays right however large |d| gets.
  const r = Math.abs(d);
  const pieces: PcPolygon[] = [];
  for (const ring of closed) {
    const pts = simplify(ringPoints(ring), Math.min(0.25, r * 0.05));
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      pieces.push([discRing(a, r)]);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-9) continue;
      const nx = (-(b.y - a.y) / len) * r;
      const ny = ((b.x - a.x) / len) * r;
      pieces.push([toPcRing([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }])]);
    }
  }
  const band: PcMultiPolygon = pieces.length > 0 ? pc.union(pieces[0], ...pieces.slice(1)) : [];
  const result: PcMultiPolygon = d > 0 ? pc.union(base, band) : band.length > 0 ? pc.difference(base, band) : base;
  const out: { area: number; data: PathData }[] = [];
  const size = Math.max(...closed.map(pathSize));
  for (const poly of result) {
    for (const r of poly) {
      const pts = r.slice(0, -1).map(([x, y]) => ({ x, y }));
      const area = Math.abs(ringArea(pts));
      if (pts.length < 3 || area < 1e-6) continue;
      const fitted = refitPolyline(pts, true, { mode: 'curve', tol: Math.max(0.1, size * 0.0015), cornerTurn: 60, relaxPasses: 0 });
      const data: PathData = fitted.nodes.length >= 3 ? { ...fitted, closed: true } : { closed: true, nodes: pts.map((anchor) => ({ anchor })) };
      out.push({ area, data });
    }
  }
  out.sort((a, b) => b.area - a.area);
  return out.map((r) => r.data);
}

/** Why `op` can't run on this object, or null when it can. Shared by the editor and agents. */
export function shapeModifyBlocker(obj: SceneObject, asset: VectorAsset | undefined, op: ShapeModifyOp, scopeObjects: readonly SceneObject[]): string | null {
  if (!asset || asset.kind !== 'vector' || asset.shapeType !== 'path' || !asset.path || asset.path.nodes.length < 2) return 'not a path';
  if (obj.shapeTrack && obj.shapeTrack.length > 0) return 'a morphing path';
  if (obj.boolean) return 'a boolean result';
  if (scopeObjects.some((o) => o.boolean?.operandIds.includes(obj.id))) return 'part of a live boolean';
  if (obj.skin) return 'skinned to bones';
  if (obj.pinWarp) return 'pin-warped';
  if (op.kind === 'expand' && ![asset.path, ...(asset.compoundRings ?? [])].some((r) => r.closed)) return 'an open path (Expand Fill needs a closed shape)';
  return null;
}

/** The object's scale on Stage, so Expand Fill distances are Stage pixels. */
function stageScale(obj: SceneObject, time: number): number {
  const s = sampleObject(obj, time);
  const k = Math.sqrt(Math.abs((s.scaleX ?? 1) * (s.scaleY ?? 1)));
  return k > 1e-6 ? k : 1;
}

function omitPrimitiveTracks(tracks: SceneObject['tracks']): SceneObject['tracks'] {
  // Built here, not at module level, so the runtime bundle (which never modifies shapes) stays as it was.
  const keys: readonly (keyof SceneObject['tracks'])[] = [...PRIMITIVE_PROPERTIES, 'cornerRadius'];
  const rest = { ...tracks };
  for (const key of keys) delete rest[key];
  return rest;
}

function withoutPrimitiveAndRings({ primitive: _primitive, compoundRings: _compoundRings, ...rest }: VectorAsset): VectorAsset {
  return rest;
}

export interface ShapeModifyEffect {
  nextAsset: VectorAsset;
  nextObj: SceneObject;
}

/** Apply `op` to a path object (gate first with `shapeModifyBlocker`). Returns null when nothing
 *  changes, or when an inset would remove the whole shape. The rotate/scale pivot is pinned
 *  where it was, so the object doesn't jump when it is later turned or scaled. */
export function computeShapeModifyEffect(obj: SceneObject, asset: VectorAsset, op: ShapeModifyOp, time = 0): ShapeModifyEffect | null {
  const path = asset.path;
  if (!path || path.nodes.length < 2) return null;
  const rings = [path, ...(asset.compoundRings ?? [])];
  let next: PathData[];
  switch (op.kind) {
    case 'smooth':
      next = rings.map((r) => smoothPathData(r, op.strength));
      break;
    case 'straighten':
      next = rings.map((r) => straightenPathData(r, op.strength, op.recognizeShapes !== false));
      break;
    case 'optimize':
      next = rings.map((r) => optimizePathData(r, op.amount));
      break;
    case 'expand': {
      const d = finite(op.distance, 0) / stageScale(obj, time);
      if (d === 0) return null;
      next = expandFillRings(rings, d);
      if (next.length === 0) return null;
      break;
    }
  }
  if (JSON.stringify(next) === JSON.stringify(rings)) return null;
  const anchor =
    obj.anchorMode === 'fraction'
      ? (() => {
          const box = pathBounds(path);
          return { x: box.x + obj.anchorX * box.width, y: box.y + obj.anchorY * box.height };
        })()
      : { x: obj.anchorX, y: obj.anchorY };
  const nextAsset: VectorAsset = {
    ...withoutPrimitiveAndRings(asset),
    path: next[0],
    ...(next.length > 1 ? { compoundRings: next.slice(1) } : {}),
  };
  const nextObj: SceneObject = { ...obj, tracks: omitPrimitiveTracks(obj.tracks), anchorMode: 'absolute', anchorX: anchor.x, anchorY: anchor.y };
  return { nextAsset, nextObj };
}

// ---------------------------------------------------------------- Soften Fill Edges

/** Soften Fill Edges limits. */
export const MAX_SOFTEN_STEPS = 32;
export const DEFAULT_SOFTEN = { distance: 4, steps: 4, direction: 'expand' as const };

export interface SoftenOptions {
  /** Stage pixels the soft edge reaches. */
  distance: number;
  /** Number of bands (1..32). */
  steps: number;
  /** 'expand' (default) feathers outward from the shape; 'inset' feathers inside its edge. */
  direction?: 'expand' | 'inset';
}

export interface SoftenEdit {
  objects: SceneObject[];
  assets: Project['assets'];
  /** The banded objects added, innermost first. */
  bandIds: string[];
}

function bandOpacity(k: number, steps: number): number {
  return Math.round((1 - k / (steps + 1)) * 1000) / 1000;
}

function scaledOpacity({ opacity, ...rest }: SceneObject['tracks'], k: number): SceneObject['tracks'] {
  return opacity ? { ...rest, opacity: opacity.map((f) => ({ ...f, value: f.value * k })) } : rest;
}

/** Strip what must not be copied onto a band: identity-bearing behaviour and per-node data. */
function bandBase({ behaviors: _b, drivers: _d, isMask: _m, notes: _n, tags: _t, ...rest }: SceneObject): SceneObject {
  return rest;
}

/** Soften Fill Edges (Animate's Modify › Shape): `steps` bands of the shape's fill at falling
 *  opacity, nested one inside the next, out to `distance` Stage pixels beyond the edge (expand)
 *  or in from it (inset, which also shrinks the solid core). The bands are new objects stacked
 *  just above the shape that move with it. `project.objects` is the active scene list; gate the
 *  object with `shapeModifyBlocker(…, { kind: 'expand' })` first. Null when nothing would show
 *  (an open path, or an inset that eats the whole shape). */
export function softenFillEdges(project: Project, objectId: string, opts: SoftenOptions, time = 0, makeId: () => string = newId): SoftenEdit | null {
  const obj = project.objects.find((o) => o.id === objectId);
  const asset = obj && project.assets.find((a) => a.id === obj.assetId);
  if (!obj || asset?.kind !== 'vector' || !asset.path) return null;
  const steps = Math.round(clamp(finite(opts.steps, DEFAULT_SOFTEN.steps), 1, MAX_SOFTEN_STEPS));
  const distance = clamp(Math.abs(finite(opts.distance, DEFAULT_SOFTEN.distance)), 0, MAX_EXPAND_DISTANCE) / stageScale(obj, time);
  if (distance === 0) return null;
  const rings = [asset.path, ...(asset.compoundRings ?? [])].filter((r) => r.closed);
  if (rings.length === 0) return null;
  const inset = opts.direction === 'inset';
  // Nested regions, innermost (the solid core) first.
  const levels: PathData[][] = [];
  for (let k = 0; k <= steps; k++) {
    const d = inset ? -distance * (1 - k / steps) : (distance * k) / steps;
    const r = d === 0 ? rings : expandFillRings(rings, d);
    if (r.length === 0) {
      if (levels.length > 0) return null;
      continue; // this deep an inset leaves nothing: the core starts further out
    }
    levels.push(r);
  }
  if (levels.length < 2) return null;
  const anchor =
    obj.anchorMode === 'fraction'
      ? (() => {
          const box = pathBounds(asset.path);
          return { x: box.x + obj.anchorX * box.width, y: box.y + obj.anchorY * box.height };
        })()
      : { x: obj.anchorX, y: obj.anchorY };
  const pinned = { anchorMode: 'absolute' as const, anchorX: anchor.x, anchorY: anchor.y };
  const bandStyle: VectorAsset['style'] = { ...asset.style, stroke: 'none', strokeWidth: 0 };
  delete bandStyle.strokeGradient;
  delete bandStyle.strokeSwatch;
  delete bandStyle.strokeDasharray;
  delete bandStyle.strokeDashoffset;
  delete bandStyle.widthProfile;
  const newAssets: VectorAsset[] = [];
  const bands: SceneObject[] = [];
  const count = levels.length - 1;
  for (let k = 1; k <= count; k++) {
    // A band is the ring between two nested levels: the outer level's rings plus the inner
    // level's as holes (even-odd).
    const outer = levels[k];
    const inner = levels[k - 1];
    const id = makeId();
    const bandAsset: VectorAsset = {
      id: `${id}-asset`,
      kind: 'vector',
      name: `${asset.name} soft edge`,
      shapeType: 'path',
      style: bandStyle,
      path: outer[0],
      compoundRings: [...outer.slice(1), ...inner],
    };
    newAssets.push(bandAsset);
    const alpha = bandOpacity(k, count);
    const base = bandBase(structuredClone(obj));
    bands.push({
      ...base,
      ...pinned,
      id,
      assetId: bandAsset.id,
      name: `${obj.name} soft edge ${k}`,
      zOrder: obj.zOrder + k,
      base: { ...base.base, opacity: base.base.opacity * alpha },
      tracks: scaledOpacity(omitPrimitiveTracks(base.tracks), alpha),
    });
  }
  // The core: the original object, shrunk to the innermost level for an inset.
  let core: SceneObject = { ...obj, ...pinned };
  let assets = project.assets;
  if (inset) {
    const coreAsset: VectorAsset = { ...withoutPrimitiveAndRings(asset), path: levels[0][0], ...(levels[0].length > 1 ? { compoundRings: levels[0].slice(1) } : {}) };
    assets = assets.map((a) => (a.id === asset.id ? coreAsset : a));
    core = { ...core, tracks: omitPrimitiveTracks(obj.tracks) };
  }
  const objects = project.objects.flatMap((o) => {
    if (o.id === obj.id) return [core, ...bands];
    return o.zOrder > obj.zOrder ? [{ ...o, zOrder: o.zOrder + count }] : [o];
  });
  return { objects, assets: [...assets, ...newAssets], bandIds: bands.map((b) => b.id) };
}
