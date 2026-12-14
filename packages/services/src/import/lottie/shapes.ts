// Lottie import (roadmap 16): shape layer contents — groups, geometry (paths, rectangles, ellipses,
// polystars), paint (fills, strokes, gradients) and trim paths — as Savig vector objects.
//
// In Lottie a paint item paints every geometry listed BEFORE it in its group, and the geometry of
// nested groups too; items earlier in a list draw on top. The importer walks a group's items in
// order and gathers consecutive geometries that share the same paints into a "run". A run becomes
// one object per paint (a fill and the stroke over it merge into one object when they can), so a
// shape keeps its holes (rings of one run share an object, drawn even-odd) and its stacking.
import { KAPPA, pathBounds, flattenPath, interpolate } from '@savig/engine';
import type {
  ColorKeyframe,
  Gradient,
  GradientStop,
  Keyframe,
  PathData,
  PathNode,
  SceneObject,
  ShapeKeyframe,
  VectorAsset,
  VectorShapeType,
  VectorStyle,
} from '@savig/engine';
import { setChannel, transformGroups, type IdSource, type ONode } from './build';
import {
  HOLD_EPSILON,
  LIMITS,
  colorToHex,
  combine,
  firstValue,
  isObj,
  isStatic,
  num,
  numArray,
  readAnimated,
  readScalar,
  readVector,
  resample,
  toTrack,
  type Animated,
  type Channel,
  type ImportContext,
} from './props';

export interface ShapeContext extends ImportContext {
  ids: IdSource;
  assets: VectorAsset[];
  /** Objects made so far, against LIMITS.objects. */
  count: { objects: number };
}

type Item = Record<string, unknown>;
const GEOMETRY = new Set(['sh', 'rc', 'el', 'sr']);
const PAINT = new Set(['fl', 'st', 'gf', 'gs']);
const interp = (track: Keyframe[], t: number) => interpolate(track, t);

/** A shape layer's `shapes` list (or a group's `it`) as nodes, top first. */
export function buildShapeItems(raw: unknown, ctx: ShapeContext, inherited: { paints: Item[]; trims: Item[] }, depth: number): ONode[] {
  if (!Array.isArray(raw)) return [];
  if (depth > LIMITS.depth) {
    ctx.warn('Shape groups nested too deeply were left out.');
    return [];
  }
  const items = raw.filter((it): it is Item => isObj(it) && it.hd !== true);
  const out: ONode[] = [];
  const after = (i: number, set: Set<string>) => items.filter((it, j) => j > i && set.has(String(it.ty)));
  let run: { geoms: Item[]; key: string; paints: Item[]; trims: Item[] } | undefined;
  const flush = () => {
    if (run) out.push(...runNodes(run.geoms, run.paints, run.trims, ctx));
    run = undefined;
  };
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const ty = String(it.ty);
    if (ty === 'gr') {
      flush();
      const paints = [...after(i, PAINT), ...inherited.paints];
      const trims = [...after(i, new Set(['tm'])), ...inherited.trims];
      const node = groupItemNode(it, ctx, paints, trims, depth);
      if (node) out.push(node);
    } else if (GEOMETRY.has(ty)) {
      const paints = [...after(i, PAINT), ...inherited.paints];
      const trims = [...after(i, new Set(['tm'])), ...inherited.trims];
      const key = [...paints, ...trims].map((p) => items.indexOf(p) + ':' + inherited.paints.indexOf(p)).join(',');
      if (run && run.key === key) run.geoms.push(it);
      else {
        flush();
        run = { geoms: [it], key, paints, trims };
      }
    } else if (ty === 'rp') ctx.warn('Repeaters are not imported; the shape is drawn once.');
    else if (ty === 'mm') ctx.warn('Merge Paths is not imported; the paths are drawn separately.');
    else if (ty === 'rd') ctx.warn('Round Corners is not imported.');
    else if (ty === 'pb' || ty === 'zz' || ty === 'op' || ty === 'tw') ctx.warn(`The "${ty}" shape modifier is not imported.`);
  }
  flush();
  return out;
}

function groupItemNode(it: Item, ctx: ShapeContext, paints: Item[], trims: Item[], depth: number): ONode | undefined {
  const list = Array.isArray(it.it) ? (it.it as unknown[]) : [];
  const tr = list.find((x) => isObj(x) && x.ty === 'tr');
  const name = typeof it.nm === 'string' && it.nm ? it.nm : 'Group';
  const { top, leaf } = transformGroups(tr, ctx, ctx.ids, name);
  leaf.children!.push(...buildShapeItems(list, ctx, { paints, trims }, depth + 1));
  if (countLeaves(top) === 0) return undefined;
  return top;
}

function countLeaves(n: ONode): number {
  if (!n.children) return 1;
  return n.children.reduce((s, c) => s + countLeaves(c), 0);
}

// ---- geometry ----

interface Geometry {
  type: VectorShapeType;
  /** Static first-frame path (every geometry has one, for bounds, length and merging). */
  path: PathData;
  /** Path keys when the outline animates. */
  shapeTrack?: ShapeKeyframe[];
  /** For a rect / ellipse primitive: its geometry channels and top-left position channels. */
  prim?: { geometry: Partial<Record<'width' | 'height' | 'cornerRadius' | 'radiusX' | 'radiusY', Channel>>; x: Channel; y: Channel };
  name: string;
}

export function readPathValue(v: unknown): PathData | undefined {
  const s = Array.isArray(v) && v.length === 1 && isObj(v[0]) ? v[0] : v;
  if (!isObj(s)) return undefined;
  const vs = Array.isArray(s.v) ? s.v.slice(0, LIMITS.nodes) : [];
  const ins = Array.isArray(s.i) ? s.i : [];
  const outs = Array.isArray(s.o) ? s.o : [];
  const nodes: PathNode[] = [];
  for (let j = 0; j < vs.length; j++) {
    const a = numArray(vs[j], 2);
    if (a.length < 2) continue;
    const node: PathNode = { anchor: { x: a[0], y: a[1] } };
    const ii = numArray(ins[j], 2);
    const oo = numArray(outs[j], 2);
    if (ii.length === 2 && (ii[0] !== 0 || ii[1] !== 0)) node.in = { x: ii[0], y: ii[1] };
    if (oo.length === 2 && (oo[0] !== 0 || oo[1] !== 0)) node.out = { x: oo[0], y: oo[1] };
    nodes.push(node);
  }
  return { nodes, closed: s.c === true || s.c === 1 };
}

function shapeTrackFrom(a: Animated<PathData>): ShapeKeyframe[] | undefined {
  if (isStatic(a)) return undefined;
  const out: ShapeKeyframe[] = [];
  a.keys.forEach((k, n) => {
    if (k.ease === 'hold' && n < a.keys.length - 1) {
      out.push({ time: k.time, path: k.value, easing: 'linear' });
      const end = a.keys[n + 1].time - HOLD_EPSILON;
      if (end > k.time) out.push({ time: end, path: k.value, easing: 'linear' });
    } else out.push({ time: k.time, path: k.value, easing: k.ease && k.ease !== 'hold' ? k.ease[0] : 'linear' });
  });
  return out;
}

function rectPath(x: number, y: number, w: number, h: number, r: number): PathData {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr <= 0) {
    return { closed: true, nodes: [{ anchor: { x, y } }, { anchor: { x: x + w, y } }, { anchor: { x: x + w, y: y + h } }, { anchor: { x, y: y + h } }] };
  }
  const k = KAPPA * rr;
  return {
    closed: true,
    nodes: [
      { anchor: { x: x + rr, y }, in: { x: -k, y: 0 } },
      { anchor: { x: x + w - rr, y }, out: { x: k, y: 0 } },
      { anchor: { x: x + w, y: y + rr }, in: { x: 0, y: -k } },
      { anchor: { x: x + w, y: y + h - rr }, out: { x: 0, y: k } },
      { anchor: { x: x + w - rr, y: y + h }, in: { x: k, y: 0 } },
      { anchor: { x: x + rr, y: y + h }, out: { x: -k, y: 0 } },
      { anchor: { x, y: y + h - rr }, in: { x: 0, y: k } },
      { anchor: { x, y: y + rr }, out: { x: 0, y: -k } },
    ],
  };
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathData {
  const kx = KAPPA * rx;
  const ky = KAPPA * ry;
  return {
    closed: true,
    nodes: [
      { anchor: { x: cx, y: cy - ry }, in: { x: -kx, y: 0 }, out: { x: kx, y: 0 } },
      { anchor: { x: cx + rx, y: cy }, in: { x: 0, y: -ky }, out: { x: 0, y: ky } },
      { anchor: { x: cx, y: cy + ry }, in: { x: kx, y: 0 }, out: { x: -kx, y: 0 } },
      { anchor: { x: cx - rx, y: cy }, in: { x: 0, y: ky }, out: { x: 0, y: -ky } },
    ],
  };
}

function starPath(cx: number, cy: number, points: number, outer: number, inner: number, rotation: number, star: boolean): PathData {
  const n = Math.max(3, Math.min(1000, Math.round(points)));
  const nodes: PathNode[] = [];
  const steps = star ? n * 2 : n;
  for (let i = 0; i < steps; i++) {
    const ang = ((rotation - 90 + (i * 360) / steps) * Math.PI) / 180;
    const r = star && i % 2 === 1 ? inner : outer;
    nodes.push({ anchor: { x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) } });
  }
  return { closed: true, nodes };
}

function readGeometry(it: Item, ctx: ShapeContext): Geometry | undefined {
  const ty = String(it.ty);
  const name = typeof it.nm === 'string' && it.nm ? it.nm : ty === 'rc' ? 'Rectangle' : ty === 'el' ? 'Ellipse' : ty === 'sr' ? 'Star' : 'Path';
  if (ty === 'sh') {
    const a = readAnimated(it.ks, ctx, readPathValue, { nodes: [], closed: false });
    const path = firstValue(a);
    if (path.nodes.length < 2) return undefined;
    // Keys whose node counts differ are reconciled by the morph, as in any Savig shape tween.
    const track = shapeTrackFrom(a);
    return { type: 'path', path, ...(track ? { shapeTrack: track } : {}), name };
  }
  if (ty === 'rc') {
    const p = readVector(it.p, ctx, [0, 0], 2);
    const s = readVector(it.s, ctx, [0, 0], 2);
    const r = readScalar(it.r, ctx, 0);
    const w = toTrack(s, (v) => v[0], 0);
    const h = toTrack(s, (v) => v[1], 1);
    const px = toTrack(p, (v) => v[0], 0);
    const py = toTrack(p, (v) => v[1], 1);
    const [fx, fy] = firstValue(p);
    const [fw, fh] = firstValue(s);
    const fr = firstValue(r);
    return {
      type: 'rect',
      path: rectPath(fx - fw / 2, fy - fh / 2, fw, fh, fr),
      prim: {
        geometry: { width: w, height: h, ...(isStatic(r) && r.static === 0 ? {} : { cornerRadius: toTrack(r, (v) => v) }) },
        x: combine(px, w, (c, size) => c - size / 2, interp, ctx.fr),
        y: combine(py, h, (c, size) => c - size / 2, interp, ctx.fr),
      },
      name,
    };
  }
  if (ty === 'el') {
    const p = readVector(it.p, ctx, [0, 0], 2);
    const s = readVector(it.s, ctx, [0, 0], 2);
    const rx = toTrack(s, (v) => v[0] / 2, 0);
    const ry = toTrack(s, (v) => v[1] / 2, 1);
    const px = toTrack(p, (v) => v[0], 0);
    const py = toTrack(p, (v) => v[1], 1);
    const [fx, fy] = firstValue(p);
    const [fw, fh] = firstValue(s);
    return {
      type: 'ellipse',
      path: ellipsePath(fx, fy, fw / 2, fh / 2),
      prim: {
        geometry: { radiusX: rx, radiusY: ry },
        x: combine(px, rx, (c, r) => c - r, interp, ctx.fr),
        y: combine(py, ry, (c, r) => c - r, interp, ctx.fr),
      },
      name,
    };
  }
  if (ty === 'sr') {
    const star = num(it.sy, 1) !== 2;
    const p = readVector(it.p, ctx, [0, 0], 2);
    const pt = readScalar(it.pt, ctx, 5);
    const or = readScalar(it.or, ctx, 0);
    const ir = readScalar(it.ir, ctx, 0);
    const r = readScalar(it.r, ctx, 0);
    if (num(firstValue(readScalar(it.is, ctx, 0))) !== 0 || num(firstValue(readScalar(it.os, ctx, 0))) !== 0) {
      ctx.warn('Polystar roundness is not imported; the points are sharp.');
    }
    const at = (t: number | undefined) => {
      const v = <T,>(a: Animated<T>, f: (x: T) => number) => (t === undefined || isStatic(a) ? f(firstValue(a)) : interpolate(toTrack(a, f) as Keyframe[], t));
      return starPath(v(p, (x) => x[0]), v(p, (x) => x[1]), v(pt, (x) => x), v(or, (x) => x), v(ir, (x) => x), v(r, (x) => x), star);
    };
    const path = at(undefined);
    const tracks: Keyframe[][] = [];
    if (!isStatic(p)) tracks.push(toTrack(p, (x) => x[0]) as Keyframe[]);
    for (const a of [pt, or, ir, r]) if (!isStatic(a)) tracks.push(toTrack(a, (x) => x) as Keyframe[]);
    if (tracks.length === 0) return { type: 'path', path, name };
    const times = resample(tracks, () => 0, ctx.fr).map((k) => k.time);
    return { type: 'path', path, shapeTrack: times.map((t) => ({ time: t, path: at(t), easing: 'linear' })), name };
  }
  return undefined;
}

// ---- paint ----

function paintOpacity(it: Item, ctx: ShapeContext): Channel {
  return toTrack(readScalar(it.o, ctx, 100), (v) => v / 100);
}

function readColor(it: Item, ctx: ShapeContext): { hex: string; track?: ColorKeyframe[] } {
  const c = readVector(it.c, ctx, [0, 0, 0, 1], 1);
  const hex = colorToHex(firstValue(c));
  if (isStatic(c)) return { hex };
  const t = toTrack({ keys: c.keys.map((k) => ({ ...k, value: 0 })) }, (v) => v) as Keyframe[];
  // Re-read the keys as colors: toTrack keeps holds and eases; map each key back to its color.
  const byTime = new Map(c.keys.map((k) => [k.time, colorToHex(k.value)]));
  let last = hex;
  const track: ColorKeyframe[] = t.map((k) => {
    const v = byTime.get(k.time);
    if (v) last = v;
    return { time: k.time, value: v ?? last, easing: k.easing };
  });
  return { hex, track };
}

function readGradient(it: Item, ctx: ShapeContext, box: { x: number; y: number; width: number; height: number }): Gradient | undefined {
  const g = isObj(it.g) ? it.g : {};
  const count = Math.max(0, Math.min(256, Math.round(num(g.p))));
  const data = readAnimated(g.k, ctx, (v) => { const a = numArray(v, 4096); return a.length ? a : undefined; }, [] as number[]);
  if (!isStatic(data) || !isStatic(readVector(it.s, ctx, [0, 0], 2)) || !isStatic(readVector(it.e, ctx, [0, 0], 2))) {
    ctx.warn('Animated gradients are imported at their first frame.');
  }
  const k = firstValue(data);
  if (count === 0 || k.length < count * 4) return undefined;
  const alphas: { o: number; a: number }[] = [];
  for (let j = count * 4; j + 1 < k.length; j += 2) alphas.push({ o: k[j], a: k[j + 1] });
  const alphaAt = (o: number) => {
    if (alphas.length === 0) return 1;
    if (o <= alphas[0].o) return alphas[0].a;
    for (let j = 1; j < alphas.length; j++) {
      if (o <= alphas[j].o) {
        const a = alphas[j - 1];
        const b = alphas[j];
        const f = b.o === a.o ? 0 : (o - a.o) / (b.o - a.o);
        return a.a + (b.a - a.a) * f;
      }
    }
    return alphas[alphas.length - 1].a;
  };
  const stops: GradientStop[] = [];
  for (let j = 0; j < count; j++) {
    const o = Math.min(1, Math.max(0, k[j * 4]));
    const stop: GradientStop = { offset: o, color: colorToHex([k[j * 4 + 1], k[j * 4 + 2], k[j * 4 + 3]]) };
    const a = alphaAt(o);
    if (a < 1) stop.opacity = Math.max(0, a);
    stops.push(stop);
  }
  const s = firstValue(readVector(it.s, ctx, [0, 0], 2));
  const e = firstValue(readVector(it.e, ctx, [0, 0], 2));
  const w = box.width || 1;
  const h = box.height || 1;
  const fx = (x: number) => (x - box.x) / w;
  const fy = (y: number) => (y - box.y) / h;
  if (num(it.t, 1) === 2) {
    const r = Math.hypot(e[0] - s[0], e[1] - s[1]) / ((w + h) / 2);
    if (num(firstValue(readScalar(it.h, ctx, 0))) !== 0) ctx.warn('Radial gradient highlights are not imported.');
    return { type: 'radial', cx: fx(s[0]), cy: fy(s[1]), r, stops };
  }
  return { type: 'linear', x1: fx(s[0]), y1: fy(s[1]), x2: fx(e[0]), y2: fy(e[1]), stops };
}

const LINECAP = { 1: 'butt', 2: 'round', 3: 'square' } as const;
const LINEJOIN = { 1: 'miter', 2: 'round', 3: 'bevel' } as const;

interface PaintResult {
  style: Partial<VectorStyle>;
  colorTracks?: SceneObject['colorTracks'];
  opacity: Channel;
}

function applyFill(it: Item, ctx: ShapeContext, box: { x: number; y: number; width: number; height: number }): PaintResult {
  const style: Partial<VectorStyle> = {};
  let colorTracks: SceneObject['colorTracks'];
  if (it.ty === 'gf') {
    const g = readGradient(it, ctx, box);
    style.fill = g?.stops[0]?.color ?? '#000000';
    if (g) style.fillGradient = g;
  } else {
    const c = readColor(it, ctx);
    style.fill = c.hex;
    if (c.track) colorTracks = { fill: c.track };
  }
  return { style, colorTracks, opacity: paintOpacity(it, ctx) };
}

function applyStroke(it: Item, ctx: ShapeContext, box: { x: number; y: number; width: number; height: number }, length: number): PaintResult {
  const style: Partial<VectorStyle> = {};
  let colorTracks: SceneObject['colorTracks'];
  if (it.ty === 'gs') {
    const g = readGradient(it, ctx, box);
    style.stroke = g?.stops[0]?.color ?? '#000000';
    if (g) style.strokeGradient = g;
  } else {
    const c = readColor(it, ctx);
    style.stroke = c.hex;
    if (c.track) colorTracks = { stroke: c.track };
  }
  const w = readScalar(it.w, ctx, 1);
  if (!isStatic(w)) ctx.warn('Animated stroke widths are imported at their first frame.');
  style.strokeWidth = Math.max(0, firstValue(w));
  const lc = LINECAP[num(it.lc, 2) as 1 | 2 | 3];
  const lj = LINEJOIN[num(it.lj, 2) as 1 | 2 | 3];
  if (lc && lc !== 'butt') style.strokeLinecap = lc;
  if (lj && lj !== 'miter') style.strokeLinejoin = lj;
  if (Array.isArray(it.d) && it.d.length > 0 && length > 0) {
    const dash: number[] = [];
    let offset = 0;
    for (const d of it.d) {
      if (!isObj(d)) continue;
      const v = readScalar(d.v, ctx, 0);
      if (!isStatic(v)) ctx.warn('Animated dashes are imported at their first frame.');
      const value = Math.max(0, firstValue(v)) / length;
      if (d.n === 'o') offset = value;
      else dash.push(value);
    }
    if (dash.length > 0 && dash.some((x) => x > 0)) {
      style.strokeDasharray = dash;
      if (offset) style.strokeDashoffset = offset;
    }
  }
  return { style, colorTracks, opacity: paintOpacity(it, ctx) };
}

// ---- runs to objects ----

function runNodes(geomItems: Item[], paints: Item[], trims: Item[], ctx: ShapeContext): ONode[] {
  if (paints.length === 0) return [];
  const geoms = geomItems.map((g) => readGeometry(g, ctx)).filter((g): g is Geometry => !!g);
  if (geoms.length === 0) return [];
  const trim = trims.length > 0 ? readTrim(trims, ctx) : undefined;
  const animated = geoms.some((g) => g.shapeTrack || (g.prim && primAnimated(g)));
  // One object per geometry when it animates or is trimmed; otherwise the run shares one object.
  const units: Geometry[] = geoms.length === 1 || animated || trim ? geoms : [mergeGeometries(geoms)];
  const out: ONode[] = [];
  for (const g of units) {
    // Paint order: the first listed paint draws on top. A stroke listed above a fill merges with it.
    const groups: Item[][] = [];
    for (let i = 0; i < paints.length; i++) {
      const p = paints[i];
      const q = paints[i + 1];
      const isStroke = (x: Item) => x.ty === 'st' || x.ty === 'gs';
      const isFill = (x: Item) => x.ty === 'fl' || x.ty === 'gf';
      if (q && isStroke(p) && isFill(q) && sameOpacity(p, q, ctx)) {
        groups.push([p, q]);
        i++;
      } else groups.push([p]);
    }
    for (const grp of groups) {
      const node = objectFor(g, grp, trim, ctx);
      if (node) out.push(node);
    }
  }
  return out;
}

function primAnimated(g: Geometry): boolean {
  if (!g.prim) return false;
  return typeof g.prim.x !== 'number' || typeof g.prim.y !== 'number' || Object.values(g.prim.geometry).some((c) => typeof c !== 'number');
}

function sameOpacity(a: Item, b: Item, ctx: ShapeContext): boolean {
  const oa = readScalar(a.o, ctx, 100);
  const ob = readScalar(b.o, ctx, 100);
  return isStatic(oa) && isStatic(ob) && oa.static === ob.static;
}

function mergeGeometries(geoms: Geometry[]): Geometry {
  return { type: 'path', path: geoms[0].path, name: geoms[0].name, merged: geoms.slice(1).map((g) => g.path) } as Geometry & { merged: PathData[] };
}

function readTrim(trims: Item[], ctx: ShapeContext): SceneObject['trim'] | undefined {
  if (trims.length > 1) ctx.warn('Several trim paths on one shape are imported as the innermost one.');
  const t = trims[0];
  const s = readScalar(t.s, ctx, 0);
  const e = readScalar(t.e, ctx, 100);
  const o = readScalar(t.o, ctx, 0);
  const start = toTrack(s, (v) => v / 100);
  const end = toTrack(e, (v) => v / 100);
  const offset = toTrack(o, (v) => v / 360);
  const first = (c: Channel) => (typeof c === 'number' ? c : c[0].value);
  const trim: NonNullable<SceneObject['trim']> = { start: first(start), end: first(end), offset: first(offset) };
  if (typeof start !== 'number') trim.startTrack = start;
  if (typeof end !== 'number') trim.endTrack = end;
  if (typeof offset !== 'number') trim.offsetTrack = offset;
  if (!trim.startTrack && !trim.endTrack && !trim.offsetTrack && trim.start === 0 && trim.end === 1 && trim.offset === 0) return undefined;
  return trim;
}

function objectFor(g: Geometry, paints: Item[], trim: SceneObject['trim'] | undefined, ctx: ShapeContext): ONode | undefined {
  if (ctx.count.objects >= LIMITS.objects) {
    if (ctx.count.objects === LIMITS.objects) ctx.warn(`The animation has more than ${LIMITS.objects} shapes; the rest were left out.`);
    ctx.count.objects++;
    return undefined;
  }
  ctx.count.objects++;
  const merged = (g as Geometry & { merged?: PathData[] }).merged;
  const box = merged ? unionBounds([g.path, ...merged]) : pathBounds(g.path);
  const length = flattenPath(g.path).total + (merged ?? []).reduce((s, p) => s + flattenPath(p).total, 0);
  const id = ctx.ids.next('shape');
  const style: VectorStyle = { fill: 'none', stroke: 'none', strokeWidth: 0 };
  const obj: SceneObject = {
    id,
    name: g.name,
    assetId: `${id}-asset`,
    zOrder: 0,
    anchorMode: 'fraction',
    anchorX: 0.5,
    anchorY: 0.5,
    base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
    tracks: {},
  };
  let opacity: Channel = 1;
  let hasStroke = false;
  for (const p of paints) {
    const isStroke = p.ty === 'st' || p.ty === 'gs';
    const r = isStroke ? applyStroke(p, ctx, box, length) : applyFill(p, ctx, box);
    Object.assign(style, r.style);
    if (r.colorTracks) obj.colorTracks = { ...obj.colorTracks, ...r.colorTracks };
    opacity = r.opacity; // merged paints share one opacity (sameOpacity)
    hasStroke ||= isStroke;
  }
  setChannel(obj, 'opacity', opacity);
  const asset: VectorAsset = { id: obj.assetId, kind: 'vector', name: g.name, shapeType: g.type, style };
  if (g.type === 'path') {
    asset.path = g.path;
    if (merged && merged.length > 0) asset.compoundRings = merged;
    if (g.shapeTrack) obj.shapeTrack = g.shapeTrack;
  } else if (g.prim) {
    const geometry: SceneObject['shapeBase'] = {};
    for (const [k, c] of Object.entries(g.prim.geometry) as [keyof NonNullable<SceneObject['shapeBase']>, Channel][]) {
      if (typeof c === 'number') geometry[k] = c;
      else {
        geometry[k] = c[0].value;
        obj.tracks[k] = c;
      }
    }
    obj.shapeBase = geometry;
    setChannel(obj, 'x', g.prim.x);
    setChannel(obj, 'y', g.prim.y);
  }
  if (trim && hasStroke) obj.trim = trim;
  ctx.assets.push(asset);
  return { obj };
}

function unionBounds(paths: PathData[]): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of paths) {
    const b = pathBounds(p);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

