// Lottie import (roadmap 16): the object tree the importer builds, and the transform mapping shared
// by layers and shape groups.
//
// The importer builds a tree of nodes (a group and its children, listed TOP FIRST as Lottie lists
// them) and flattens it once at the end: every object gets its `parentId` and a `zOrder` counted
// bottom-up in depth-first order, which is the order Savig draws a scene in.
import { flattenPath, interpolate } from '@savig/engine';
import type { Keyframe, MotionPath, PathData, SceneObject } from '@savig/engine';
import {
  combine,
  firstValue,
  isObj,
  isStatic,
  num,
  readScalar,
  readVector,
  toTrack,
  type Animated,
  type Channel,
  type ImportContext,
} from './props';

export interface ONode {
  obj: SceneObject;
  /** Children, top first. Only on group containers. */
  children?: ONode[];
}

export interface IdSource {
  next: (kind: string) => string;
}

export function groupNode(id: string, name: string): ONode {
  return {
    obj: {
      id,
      name,
      assetId: '',
      isGroup: true,
      zOrder: 0,
      anchorX: 0,
      anchorY: 0,
      base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
      tracks: {},
    },
    children: [],
  };
}

/** Flatten a top-first node list into objects with parentId and bottom-up zOrder. */
export function flattenNodes(nodes: ONode[]): { objects: SceneObject[]; ids: string[] } {
  const objects: SceneObject[] = [];
  let z = 0;
  const walk = (list: ONode[], parentId: string | undefined) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i];
      const obj: SceneObject = { ...n.obj, zOrder: z++ };
      if (parentId) obj.parentId = parentId;
      else delete obj.parentId;
      objects.push(obj);
      if (n.children) walk(n.children, obj.id);
    }
  };
  walk(nodes, undefined);
  return { objects, ids: objects.map((o) => o.id) };
}

/** Savig draws a group container's transform but not its opacity (only symbol instances pass
 *  opacity down). Lottie layers and shape groups fade their contents, so before flattening every
 *  group's opacity is multiplied into the leaves below it and the group's own is cleared. */
export function pushDownOpacity(nodes: ONode[], fps: number, inherited: Channel = 1): void {
  for (const n of nodes) {
    const own = opacityChannel(n.obj);
    const acc = combine(inherited, own, (a, b) => a * b, interp, fps);
    if (n.children) {
      delete n.obj.tracks.opacity;
      n.obj.base.opacity = 1;
      pushDownOpacity(n.children, fps, acc);
    } else {
      delete n.obj.tracks.opacity;
      setChannel(n.obj, 'opacity', acc);
    }
  }
}

function opacityChannel(o: SceneObject): Channel {
  const t = o.tracks.opacity;
  return t && t.length > 0 ? t : o.base.opacity;
}

/** Put a channel on an object: a number becomes the base value, keys become a track. */
export function setChannel(
  obj: SceneObject,
  prop: 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity' | 'skewX' | 'skewY',
  c: Channel,
): void {
  if (typeof c === 'number') {
    if (prop === 'skewX' || prop === 'skewY') {
      if (c !== 0) obj.base[prop] = c;
    } else obj.base[prop] = c;
    return;
  }
  if (c.length === 0) return;
  obj.base[prop] = c[0].value;
  obj.tracks[prop] = c;
}

const interp = (track: Keyframe[], t: number) => interpolate(track, t);

/** Multiply an opacity channel by a constant. */
export function scaleChannel(c: Channel, f: number): Channel {
  return typeof c === 'number' ? c * f : c.map((k) => ({ ...k, value: k.value * f }));
}

/** A Lottie transform (`ks` on a layer, `tr` in a shape group) as one or two Savig groups:
 *  `top` takes the position, rotation, scale, skew and opacity; children go in `leaf`, which is
 *  `top` itself unless the anchor animates (then an inner group carries the moving anchor).
 *  `withOpacity: false` leaves opacity out (a parent link in Lottie passes transforms only). */
export function transformGroups(
  raw: unknown,
  ctx: ImportContext,
  ids: IdSource,
  name: string,
  opts: { autoOrient?: boolean; withOpacity?: boolean } = {},
): { top: ONode; leaf: ONode; opacity: Channel } {
  const ks = isObj(raw) ? raw : {};
  const top = groupNode(ids.next('group'), name);
  const g = top.obj;

  const anchor = readVector(ks.a, ctx, [0, 0, 0], 2);
  const scale = readVector(ks.s, ctx, [100, 100, 100], 2);
  const rotation = readScalar(ks.r ?? ks.rz, ctx, 0);
  const opacityRaw = readScalar(ks.o, ctx, 100);
  const skew = readScalar(ks.sk, ctx, 0);
  const skewAxis = readScalar(ks.sa, ctx, 0);

  setChannel(g, 'scaleX', toTrack(scale, (v) => v[0] / 100, 0));
  setChannel(g, 'scaleY', toTrack(scale, (v) => v[1] / 100, 1));
  setChannel(g, 'rotation', toTrack(rotation, (v) => v, 0, { rotationMode: 'raw' }));
  if (isObj(ks.rx) || isObj(ks.ry) || isObj(ks.or)) ctx.warn('3D layer rotation (rx / ry / orientation) is not imported.');

  const skewTrack = toTrack(skew, (v) => -v);
  if (skewTrack !== 0) {
    if (!(isStatic(skewAxis) && skewAxis.static === 0)) ctx.warn('Skew on an axis other than 0° is imported as a horizontal skew.');
    setChannel(g, 'skewX', skewTrack);
  }

  const opacity = toTrack(opacityRaw, (v) => v / 100);
  if (opts.withOpacity !== false) setChannel(g, 'opacity', opacity);

  // Position: split (x and y separately) or one vector, possibly along a curved path.
  const pos = ks.p;
  let px: Channel;
  let py: Channel;
  let spatial: Animated<number[]> | undefined;
  if (isObj(pos) && (pos.s === true || pos.s === 1) && ('x' in pos || 'y' in pos)) {
    px = toTrack(readScalar(pos.x, ctx, 0), (v) => v);
    py = toTrack(readScalar(pos.y, ctx, 0), (v) => v);
  } else {
    const p = readVector(pos, ctx, [0, 0, 0], 2);
    px = toTrack(p, (v) => v[0], 0);
    py = toTrack(p, (v) => v[1], 1);
    if (!isStatic(p) && p.keys.some((k) => nonZero(k.to) || nonZero(k.ti))) spatial = p;
  }

  if (isStatic(anchor)) {
    const [ax, ay] = anchor.static;
    g.anchorX = ax;
    g.anchorY = ay;
    const motion = spatial ? motionPathFrom(spatial, ax, ay, !!opts.autoOrient) : undefined;
    if (motion) {
      g.motionPath = motion;
      g.base.x = firstValue(spatial!)[0] - ax;
      g.base.y = firstValue(spatial!)[1] - ay;
    } else {
      setChannel(g, 'x', combine(px, ax, (p, a) => p - a, interp, ctx.fr));
      setChannel(g, 'y', combine(py, ay, (p, a) => p - a, interp, ctx.fr));
      if (opts.autoOrient) ctx.warn('Auto-orient is only imported on layers that move along a curved path.');
    }
    return { top, leaf: top, opacity };
  }

  // Animated anchor: the outer group turns about its origin, an inner group slides by -anchor.
  const motion = spatial ? motionPathFrom(spatial, 0, 0, !!opts.autoOrient) : undefined;
  if (motion) {
    g.motionPath = motion;
    g.base.x = firstValue(spatial!)[0];
    g.base.y = firstValue(spatial!)[1];
  } else {
    setChannel(g, 'x', px);
    setChannel(g, 'y', py);
  }
  const inner = groupNode(ids.next('group'), `${name} anchor`);
  setChannel(inner.obj, 'x', toTrack(anchor, (v) => -v[0], 0));
  setChannel(inner.obj, 'y', toTrack(anchor, (v) => -v[1], 1));
  top.children!.push(inner);
  return { top, leaf: inner, opacity };
}

function nonZero(v: number[] | undefined): boolean {
  return !!v && v.some((n) => Math.abs(n) > 1e-9);
}

/** A curved Lottie position as a Savig motion path: one node per key with the spatial tangents as
 *  handles, paced by a progress track whose keys sit at each node's share of the arc length (Lottie
 *  eases spatial motion along the arc, so each key's ease carries over unchanged). */
export function motionPathFrom(p: Animated<number[]>, ax: number, ay: number, orient: boolean): MotionPath | undefined {
  if (isStatic(p)) return undefined;
  const keys = p.keys;
  const nodes = keys.map((k) => ({ anchor: { x: num(k.value[0]) - ax, y: num(k.value[1]) - ay } })) as PathData['nodes'];
  for (let i = 0; i < keys.length - 1; i++) {
    const to = keys[i].to;
    const ti = keys[i].ti;
    if (nonZero(to)) nodes[i].out = { x: to![0], y: to![1] };
    if (nonZero(ti)) nodes[i + 1].in = { x: ti![0], y: ti![1] };
  }
  const lengths: number[] = [0];
  for (let i = 1; i < nodes.length; i++) {
    const seg = flattenPath({ nodes: [nodes[i - 1], nodes[i]], closed: false }).total;
    lengths.push(lengths[i - 1] + seg);
  }
  const total = lengths[lengths.length - 1];
  if (!(total > 1e-9)) return undefined;
  const fractions = lengths.map((l) => l / total);
  const progress = toTrack({ keys: keys.map((k, i) => ({ ...k, value: fractions[i] })) }, (v) => v, 0);
  if (typeof progress === 'number') return undefined;
  return { path: { nodes, closed: false }, orient, progress };
}
