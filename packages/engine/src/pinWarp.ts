// Asset Warp (roadmap 18, spec 2026-12-16-asset-warp-design): pins placed on a path drawing bend
// it as they move. The deformation is rigid moving-least-squares (Schaefer et al. 2006): every
// point follows the nearby pins, turning rather than shearing, so limbs and tails bend naturally.
// Pins live in the drawing's local path coordinates; they can be keyed, and every renderer bends
// the outline the same way (sampled per frame like a skin).
import { interpolate } from './interpolate';
import { isLockedInTree } from './groupTransform';
import { sampleObject } from './sample';
import { densifyPath, vectorOutlinePath } from './skin';
import type { Asset, PathData, PathNode, PathPoint, PinWarp, SceneObject, WarpPin } from './types';

export const MAX_WARP_PINS = 64;

/** Where a pin is at `time`. */
export function pinAt(pin: WarpPin, time: number): PathPoint {
  return {
    x: pin.xTrack?.length ? interpolate(pin.xTrack, time) : pin.at.x,
    y: pin.yTrack?.length ? interpolate(pin.yTrack, time) : pin.at.y,
  };
}

/** The rigid MLS map from the pins' rest spots `p` to their current spots `q`. */
export function mlsRigidMap(p: readonly PathPoint[], q: readonly PathPoint[]): (v: PathPoint) => PathPoint {
  const n = Math.min(p.length, q.length);
  if (n === 0) return (v) => v;
  if (n === 1) {
    const dx = q[0].x - p[0].x;
    const dy = q[0].y - p[0].y;
    return (v) => ({ x: v.x + dx, y: v.y + dy });
  }
  return (v) => {
    const w = new Array<number>(n);
    let sw = 0;
    for (let i = 0; i < n; i++) {
      const d2 = (p[i].x - v.x) ** 2 + (p[i].y - v.y) ** 2;
      if (d2 < 1e-12) return { x: q[i].x, y: q[i].y };
      w[i] = 1 / d2;
      sw += w[i];
    }
    let psx = 0, psy = 0, qsx = 0, qsy = 0;
    for (let i = 0; i < n; i++) {
      psx += w[i] * p[i].x; psy += w[i] * p[i].y;
      qsx += w[i] * q[i].x; qsy += w[i] * q[i].y;
    }
    psx /= sw; psy /= sw; qsx /= sw; qsy /= sw;
    const vx = v.x - psx;
    const vy = v.y - psy;
    // fr = Σ w_i [ q̂·(p̂, -p̂⊥) ] applied to (v - p*): the rotation part only.
    let frx = 0, fry = 0;
    for (let i = 0; i < n; i++) {
      const phx = p[i].x - psx, phy = p[i].y - psy;
      const qhx = q[i].x - qsx, qhy = q[i].y - qsy;
      // A_i = w_i [[phx, phy], [phy, -phx]] · [[vx, vy], [vy, -vx]]^T  (with p̂⊥ = (-phy, phx))
      const a = phx * vx + phy * vy;
      const b = phx * vy - phy * vx;
      frx += w[i] * (qhx * a - qhy * b);
      fry += w[i] * (qhx * b + qhy * a);
    }
    const len = Math.hypot(frx, fry);
    const vlen = Math.hypot(vx, vy);
    if (len < 1e-12) return { x: v.x - psx + qsx, y: v.y - psy + qsy };
    return { x: (vlen * frx) / len + qsx, y: (vlen * fry) / len + qsy };
  };
}

/** `path` bent by the drawing's pins at `time`; unchanged without pins (or when none moved). */
export function warpedPath(obj: SceneObject, path: PathData, time: number): PathData {
  const pins = obj.pinWarp?.pins;
  if (!pins?.length) return path;
  const rest = pins.map((p) => p.rest);
  const now = pins.map((p) => pinAt(p, time));
  if (now.every((q, i) => q.x === rest[i].x && q.y === rest[i].y)) return path;
  const f = mlsRigidMap(rest, now);
  const nodes = path.nodes.map((nd): PathNode => {
    const a = f(nd.anchor);
    // Handles are offsets: map the absolute handle point and subtract the mapped anchor.
    const h = (o: PathPoint): PathPoint => {
      const m = f({ x: nd.anchor.x + o.x, y: nd.anchor.y + o.y });
      return { x: m.x - a.x, y: m.y - a.y };
    };
    return { anchor: a, ...(nd.in ? { in: h(nd.in) } : {}), ...(nd.out ? { out: h(nd.out) } : {}) };
  });
  return { nodes, closed: path.closed };
}

/** Why drawing `objectId` can't take warp pins, or null. */
export function pinWarpBlocker(objects: readonly SceneObject[], assets: readonly Asset[], objectId: string): string | null {
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  const obj = byId.get(objectId);
  const asset = obj ? assets.find((a) => a.id === obj.assetId) : undefined;
  if (!obj || obj.isGroup || asset?.kind !== 'vector') return 'Asset Warp works on one shape or path.';
  if (isLockedInTree(obj, byId as Map<string, SceneObject>)) return `"${obj.name}" is locked.`;
  if (obj.skin) return 'This drawing is bound to bones; unbind it before warping.';
  if (obj.boolean || asset.compoundRings?.length || asset.primitive) return 'Live booleans, compound shapes and polygons/stars can’t be warped yet.';
  if (obj.shapeTrack?.length) return 'Remove the shape animation before warping.';
  if (['width', 'height', 'radiusX', 'radiusY'].some((k) => obj.tracks[k as 'width']?.length)) return 'Remove the size animation before warping.';
  return null;
}

/** Add a pin at local point `at` (rest = current spot). The first pin turns a rect/ellipse into a
 *  path and densifies the outline so it bends smoothly. */
export function addWarpPin(
  objects: SceneObject[],
  assets: Asset[],
  objectId: string,
  at: PathPoint,
  opts: { id: string; time?: number },
): { objects: SceneObject[]; assets: Asset[] } | { error: string } {
  const why = pinWarpBlocker(objects, assets, objectId);
  if (why) return { error: why };
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return { error: 'A pin needs a finite position.' };
  const obj = objects.find((o) => o.id === objectId)!;
  const asset = assets.find((a) => a.id === obj.assetId)!;
  if (asset.kind !== 'vector') return { error: 'Asset Warp works on one shape or path.' };
  const pins = obj.pinWarp?.pins ?? [];
  if (pins.length >= MAX_WARP_PINS) return { error: `At most ${MAX_WARP_PINS} pins.` };
  if (pins.some((p) => p.id === opts.id)) return { error: `Pin id "${opts.id}" is taken.` };
  let nextAssets = assets;
  const nextObj: SceneObject = { ...obj, tracks: { ...obj.tracks } };
  if (pins.length === 0) {
    const g = sampleObject(obj, opts.time ?? 0).geometry ?? obj.shapeBase ?? {};
    const path = asset.shapeType === 'path' ? asset.path ?? { nodes: [], closed: false } : vectorOutlinePath(asset.shapeType, g);
    if (path.nodes.length < 2) return { error: 'The drawing needs at least two points.' };
    nextAssets = assets.map((a) => (a.id === asset.id ? { ...asset, shapeType: 'path' as const, path: densifyPath(path, 12) } : a));
    delete nextObj.shapeBase;
  }
  // A new pin joins where the warp currently puts that spot, so adding it never jumps the drawing.
  const restPin: WarpPin = { id: opts.id, rest: { x: at.x, y: at.y }, at: { x: at.x, y: at.y } };
  if (pins.length) {
    const t = opts.time ?? 0;
    const inv = mlsRigidMap(pins.map((p) => pinAt(p, t)), pins.map((p) => p.rest));
    const rest = inv(at);
    restPin.rest = { x: rest.x, y: rest.y };
  }
  nextObj.pinWarp = { pins: [...pins, restPin] };
  return { objects: objects.map((o) => (o.id === objectId ? nextObj : o)), assets: nextAssets };
}

/** Move pin `pinId` to `to` (local). With `keyAt`, keys it at that time instead of the static spot. */
export function moveWarpPin(obj: SceneObject, pinId: string, to: PathPoint, keyAt?: number): SceneObject {
  const pins = obj.pinWarp?.pins;
  const pin = pins?.find((p) => p.id === pinId);
  if (!pins || !pin) throw new Error(`no pin "${pinId}"`);
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) throw new Error('a pin needs a finite position');
  let next: WarpPin;
  if (keyAt === undefined && !pin.xTrack?.length && !pin.yTrack?.length) next = { ...pin, at: { x: to.x, y: to.y } };
  else {
    const t = keyAt ?? 0;
    const up = (tr: WarpPin['xTrack'], v: number, fallback: number) => {
      const base = tr?.length ? tr : [{ time: t, value: fallback, easing: 'linear' as const }];
      const kept = base.filter((k) => Math.abs(k.time - t) > 1e-6);
      const prior = base.find((k) => Math.abs(k.time - t) <= 1e-6)?.easing ?? 'linear';
      return [...kept, { time: t, value: v, easing: prior }].sort((a, b) => a.time - b.time);
    };
    next = { ...pin, xTrack: up(pin.xTrack, to.x, pin.at.x), yTrack: up(pin.yTrack, to.y, pin.at.y) };
  }
  return { ...obj, pinWarp: { pins: pins.map((p) => (p.id === pinId ? next : p)) } };
}

/** Remove a pin; the last one removes the warp (the drawing keeps its densified outline). */
export function removeWarpPin(obj: SceneObject, pinId: string): SceneObject {
  const pins = obj.pinWarp?.pins ?? [];
  if (!pins.some((p) => p.id === pinId)) throw new Error(`no pin "${pinId}"`);
  const left = pins.filter((p) => p.id !== pinId);
  const next = { ...obj };
  if (left.length) next.pinWarp = { pins: left };
  else delete next.pinWarp;
  return next;
}

/** Times at which any pin is keyed (for timelines and frame planners). */
export function pinWarpKeyTimes(warp: PinWarp | undefined): number[] {
  const set = new Set<number>();
  for (const p of warp?.pins ?? []) for (const k of [...(p.xTrack ?? []), ...(p.yTrack ?? [])]) set.add(k.time);
  return [...set].sort((a, b) => a - b);
}
