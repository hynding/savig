// Convert a tween to frame-by-frame (roadmap 18, spec 2026-12-16-tween-to-frames-design.md). An
// animated object is replaced by a frame-by-frame layer (spec 2026-11-07) whose keys, every
// `every` frames across the animation, each hold a STATIC copy of the object as it looked at that
// instant: transform, geometry, morphing path, colours, gradients, dash offset, trim, filters and a
// symbol instance's inner frame are all sampled and frozen. What the frames show is exactly what the
// tween drew at those times, so every renderer and export plays the result the same way.

import { objectsMaxKeyframeTime } from './duration';
import { sampleFilters } from './filters';
import { interpolate } from './interpolate';
import { snapToFrame } from './keyframes';
import { createFrameLayer, newId } from './project';
import { sampleObject } from './sample';
import { remapLocalTime } from './symbol';
import { symbolEffectiveDuration } from './duration';
import type { Asset, FrameKey, ObjectFilter, SceneObject, SymbolAsset, VectorAsset } from './types';

export interface TweenToFramesOptions {
  /** Project frame rate. */
  fps: number;
  /** One key every this many frames (1 = every frame, 2 = "on twos"). Default 1. */
  every?: number;
  /** The scene's (or symbol's) duration in seconds: the last frame holds until then. */
  duration: number;
  /** Ids for the new layer and drawings (tests); default newId(). */
  newId?: () => string;
}

export type TweenToFramesResult =
  | { ok: true; objects: SceneObject[]; assets: Asset[]; layerId: string; keyCount: number }
  | { ok: false; reason: string };

const EPS = 1e-6;
const MAX_KEYS = 2000;

/** Why `obj` can't be converted, or null when it can. */
export function tweenToFramesBlocker(obj: SceneObject, assets: Asset[]): string | null {
  if (obj.isGroup || obj.frames || obj.bone) return 'Groups, layers and bones can\'t be converted; convert the drawings inside them.';
  if (obj.isMask) return 'A mask can\'t be converted to frame-by-frame.';
  if (obj.skin) return 'A drawing bound to bones can\'t be converted yet; unbind it first.';
  if (obj.boolean) return 'A live boolean can\'t be converted; flatten it first.';
  if (obj.textPath) return 'Text on a path can\'t be converted yet.';
  if (obj.textAnimator) return 'Text with a per-character animation can\'t be converted yet.';
  if (obj.repeat) return 'A repeater can\'t be converted yet.';
  const asset = assets.find((a) => a.id === obj.assetId);
  if (!asset) return 'The object has no artwork.';
  if (asset.kind === 'audio' || asset.kind === 'data') return 'Only drawings, images, text and symbol instances can be converted.';
  if (animationSpan(obj, asset) === null) return 'The object isn\'t animated.';
  return null;
}

/** [start, end] seconds of the object's animation, or null when nothing on it changes over time.
 *  Modifiers (wiggle, loops) animate the whole timeline, so they report [0, Infinity]. */
function animationSpan(obj: SceneObject, asset: Asset): [number, number] | null {
  if (obj.modifiers && Object.keys(obj.modifiers).length > 0) return [0, Infinity];
  const times: number[] = [];
  const add = (track: { time: number }[] | undefined) => {
    for (const k of track ?? []) times.push(k.time);
  };
  for (const t of Object.values(obj.tracks)) add(t);
  add(obj.shapeTrack);
  for (const t of Object.values(obj.colorTracks ?? {})) add(t);
  for (const t of Object.values(obj.gradientTracks ?? {})) add(t);
  for (const t of Object.values(obj.filterTracks ?? {})) add(t);
  add(obj.dashOffsetTrack);
  add(obj.trim?.startTrack);
  add(obj.trim?.endTrack);
  add(obj.trim?.offsetTrack);
  add(obj.motionPath?.progress);
  add(obj.symbolTimeTrack);
  const spring = obj.bone?.spring?.baked;
  if (spring && spring.offsets.length > 1) times.push(0, (spring.offsets.length - 1) / spring.fps);
  const keyed = times.length >= 2 ? [Math.min(...times), Math.max(...times)] as [number, number] : null;
  // A symbol instance whose own timeline plays animates on its own, keys or not.
  if (asset.kind === 'symbol' && !obj.freezeFirstFrame && objectsMaxKeyframeTime(asset.objects) > 0) return [0, Infinity];
  if (!keyed || keyed[1] - keyed[0] < EPS) return null;
  return keyed;
}

/** The frame of a symbol instance's own timeline it shows at parent time `t` (mirrors flattenInstances). */
function instanceInnerTime(obj: SceneObject, asset: SymbolAsset, t: number): number {
  if (obj.freezeFirstFrame) return 0;
  if (obj.symbolTimeTrack && obj.symbolTimeTrack.length > 0) return Math.max(0, interpolate(obj.symbolTimeTrack, t));
  if (obj.symbolTime) return remapLocalTime(t, obj.symbolTime, symbolEffectiveDuration(asset));
  return t;
}

/** `obj` frozen at time `t`: a static object (and, for a vector drawing whose paint or path changes,
 *  its own static asset copy). */
export function freezeObjectAt(
  obj: SceneObject,
  asset: Asset,
  t: number,
  ids: { objectId: string; assetId: string },
): { object: SceneObject; asset?: VectorAsset } {
  const vector = asset.kind === 'vector' ? asset : undefined;
  const state = sampleObject(obj, t, vector?.primitive);
  const out: SceneObject = JSON.parse(JSON.stringify(obj)) as SceneObject;
  out.id = ids.objectId;
  out.tracks = {};
  out.base = {
    x: state.x,
    y: state.y,
    scaleX: state.scaleX,
    scaleY: state.scaleY,
    rotation: state.rotation,
    opacity: state.opacity,
    ...(state.skewX !== undefined ? { skewX: state.skewX } : {}),
    ...(state.skewY !== undefined ? { skewY: state.skewY } : {}),
    ...(state.rotationX !== undefined ? { rotationX: state.rotationX } : {}),
    ...(state.rotationY !== undefined ? { rotationY: state.rotationY } : {}),
  };
  if (state.geometry) out.shapeBase = { ...out.shapeBase, ...state.geometry };
  for (const k of ['shapeTrack', 'colorTracks', 'gradientTracks', 'dashOffsetTrack', 'motionPath', 'modifiers', 'drivers', 'filterTracks', 'symbolTime', 'symbolTimeTrack'] as const) {
    delete out[k];
  }
  if (out.bone?.spring) delete out.bone.spring;
  if (state.trim) out.trim = { start: state.trim.start, end: state.trim.end, offset: state.trim.offset };
  if (obj.filters && obj.filters.length > 0) {
    const sampled = new Map(sampleFilters(obj, t).map((f) => [f.id, f.params] as const));
    out.filters = obj.filters.map((f): ObjectFilter => {
      const params = sampled.get(f.id);
      return params ? { ...f, params: { ...params } } : { ...f };
    });
  }
  if (asset.kind === 'symbol') {
    const inner = instanceInnerTime(obj, asset, t);
    out.symbolTimeTrack = [{ time: 0, value: inner, easing: 'linear' }];
    delete out.freezeFirstFrame;
  }
  if (!vector) return { object: out };
  const changesPaint =
    state.path !== undefined || state.fill !== undefined || state.stroke !== undefined ||
    state.fillGradient !== undefined || state.strokeGradient !== undefined || state.strokeDashoffset !== undefined;
  if (!changesPaint) return { object: out };
  const style = { ...vector.style };
  if (state.fill !== undefined) { style.fill = state.fill; delete style.fillGradient; delete style.fillSwatch; }
  if (state.stroke !== undefined) { style.stroke = state.stroke; delete style.strokeGradient; delete style.strokeSwatch; }
  if (state.fillGradient !== undefined) style.fillGradient = state.fillGradient;
  if (state.strokeGradient !== undefined) style.strokeGradient = state.strokeGradient;
  if (state.strokeDashoffset !== undefined) style.strokeDashoffset = state.strokeDashoffset;
  const copy: VectorAsset = JSON.parse(JSON.stringify(vector)) as VectorAsset;
  copy.id = ids.assetId;
  copy.style = style;
  if (state.path) {
    copy.shapeType = 'path';
    copy.path = state.path;
    delete copy.primitive;
  }
  out.assetId = copy.id;
  return { object: out, asset: copy };
}

/** Replace `objectId` in `objects` with a frame-by-frame layer of static drawings (see file header).
 *  The layer takes the object's place (parent, stacking, mask) and name; its first key starts at 0
 *  holding the pose before the animation, and the last key holds to `duration`. */
export function convertTweenToFrames(
  objects: SceneObject[],
  assets: Asset[],
  objectId: string,
  opts: TweenToFramesOptions,
): TweenToFramesResult {
  const obj = objects.find((o) => o.id === objectId);
  if (!obj) return { ok: false, reason: 'The object is gone.' };
  const blocker = tweenToFramesBlocker(obj, assets);
  if (blocker) return { ok: false, reason: blocker };
  const asset = assets.find((a) => a.id === obj.assetId)!;
  const fps = opts.fps > 0 ? opts.fps : 24;
  const step = Math.max(1, Math.round(opts.every ?? 1)) / fps;
  const span = animationSpan(obj, asset)!;
  const duration = Math.max(opts.duration, 0);
  const start = snapToFrame(Math.max(0, span[0]), fps);
  const end = Number.isFinite(span[1]) ? snapToFrame(span[1], fps) : snapToFrame(duration, fps);
  const times: number[] = [];
  for (let i = 0; ; i++) {
    const t = snapToFrame(start + i * step, fps);
    if (t > end + EPS) break;
    if (Number.isFinite(span[1]) || t < duration - EPS || times.length === 0) times.push(t);
    if (times.length > MAX_KEYS) return { ok: false, reason: `That would make more than ${MAX_KEYS} frames; convert on twos or shorten the animation.` };
  }
  // The pose at `end` itself is the held last drawing when the step skipped past it.
  if (Number.isFinite(span[1]) && times[times.length - 1] < end - EPS) times.push(end);
  const mk = opts.newId ?? newId;
  const layerId = mk();
  const keys: FrameKey[] = times.map((t, i) => ({ id: mk(), time: i === 0 ? 0 : t }));
  const lastTime = keys[keys.length - 1].time;
  const layerEnd = Math.max(snapToFrame(duration, fps), snapToFrame(lastTime + 1 / fps, fps));
  const layer: SceneObject = {
    ...createFrameLayer({ id: layerId, name: obj.name, zOrder: obj.zOrder, keys, end: layerEnd }),
    ...(obj.parentId ? { parentId: obj.parentId } : {}),
    ...(obj.frameKeyId ? { frameKeyId: obj.frameKeyId } : {}),
    ...(obj.maskedBy ? { maskedBy: obj.maskedBy } : {}),
    ...(obj.hidden ? { hidden: true } : {}),
    ...(obj.locked ? { locked: true } : {}),
    ...(obj.guide ? { guide: true } : {}),
  };
  const drawings: SceneObject[] = [];
  const newAssets: VectorAsset[] = [];
  times.forEach((t, i) => {
    const frozen = freezeObjectAt(obj, asset, t, { objectId: mk(), assetId: mk() });
    const d: SceneObject = { ...frozen.object, name: `${obj.name} ${i + 1}`, parentId: layerId, frameKeyId: keys[i].id, zOrder: 0 };
    delete d.maskedBy;
    delete d.hidden;
    delete d.locked;
    delete d.guide;
    drawings.push(d);
    if (frozen.asset) newAssets.push(frozen.asset);
  });
  const nextObjects: SceneObject[] = [];
  for (const o of objects) {
    if (o.id === objectId) nextObjects.push(layer, ...drawings);
    else nextObjects.push(o);
  }
  return { ok: true, objects: nextObjects, assets: [...assets, ...newAssets], layerId, keyCount: keys.length };
}
