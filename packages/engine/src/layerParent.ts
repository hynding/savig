// Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design). An object can follow
// another object's whole transform without being regrouped: `SceneObject.followId`. The render
// side lives in groupTransform.ts (`transformParentOf` puts the followed object into the chain
// every renderer already composes); this module holds the editing helpers: who may follow whom,
// linking and unlinking without a visible jump, and releasing followers before their parent goes.
import {
  ancestorLinks,
  chainLink,
  invMapPoint,
  mapPoint,
  transformParentOf,
  type AssetLookup,
  type WorldChainLink,
} from './groupTransform';
import { sampleObject } from './sample';
import type { AnimatableProperty, Keyframe, SceneObject } from './types';

/** Why `childId` may not follow `targetId`, or null when it may. */
export type FollowRefusal = 'missing' | 'self' | 'grouped' | 'loop';

export function followRefusal(objects: readonly SceneObject[], childId: string, targetId: string): FollowRefusal | null {
  const child = objects.find((o) => o.id === childId);
  const target = objects.find((o) => o.id === targetId);
  if (!child || !target) return 'missing';
  if (childId === targetId) return 'self';
  if (child.parentId) return 'grouped';
  // The target's own chain (its groups and whatever it follows) must not pass through the child,
  // or each would wait on the other.
  const seen = new Set<string>();
  let cur: SceneObject | null = target;
  while (cur && !seen.has(cur.id)) {
    if (cur.id === childId) return 'loop';
    seen.add(cur.id);
    cur = transformParentOf(objects, cur);
  }
  return null;
}

/** The objects `childId` could follow: every other object in the list except its own followers
 *  (directly or further down) and the members of a group it is. */
export function followCandidates(objects: readonly SceneObject[], childId: string): SceneObject[] {
  return objects.filter((o) => o.id !== childId && followRefusal(objects, childId, o.id) === null);
}

/** The objects that follow `id` directly. */
export function followersOf(objects: readonly SceneObject[], id: string): SceneObject[] {
  return objects.filter((o) => o.followId === id && !o.parentId);
}

/** Every object whose transform chain reaches `id` through at least one follow link, with the
 *  members of any group among them: what moves when `id` moves, beyond its own group members. */
export function followerTreeIds(objects: readonly SceneObject[], id: string): Set<string> {
  const out = new Set<string>();
  for (const o of objects) {
    if (o.id === id) continue;
    const seen = new Set<string>([o.id]);
    let followed = false;
    let cur = o;
    for (;;) {
      const next = transformParentOf(objects, cur);
      if (!next || seen.has(next.id)) break;
      if (!cur.parentId) followed = true; // this step was a follow link
      if (next.id === id) {
        if (followed) out.add(o.id);
        break;
      }
      seen.add(next.id);
      cur = next;
    }
  }
  return out;
}

/** True when `obj` follows (directly or further up its chain) an object in `ids`: moving both
 *  together must move it once, with its parent, not twice. */
export function followsAnyOf(objects: readonly SceneObject[], obj: SceneObject, ids: ReadonlySet<string>): boolean {
  const seen = new Set<string>([obj.id]);
  let followed = false;
  let cur = obj;
  for (;;) {
    const next = transformParentOf(objects, cur);
    if (!next || seen.has(next.id)) return false;
    if (!cur.parentId) followed = true;
    if (followed && ids.has(next.id)) return true;
    seen.add(next.id);
    cur = next;
  }
}

const TRANSFORM_PROPS = ['x', 'y', 'scaleX', 'scaleY', 'rotation'] as const;

interface Pose {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

function outOf(l: WorldChainLink, t: Pose, cax: number, cay: number): Pose {
  const m = mapPoint(l.state, l.ax, l.ay, cax + t.x, cay + t.y);
  return { x: m.x - cax, y: m.y - cay, scaleX: t.scaleX * l.state.scaleX, scaleY: t.scaleY * l.state.scaleY, rotation: t.rotation + l.state.rotation };
}

function into(l: WorldChainLink, t: Pose, cax: number, cay: number): Pose {
  const sx = l.state.scaleX || 1e-9;
  const sy = l.state.scaleY || 1e-9;
  const p = invMapPoint({ ...l.state, scaleX: sx, scaleY: sy }, l.ax, l.ay, cax + t.x, cay + t.y);
  return { x: p.x - cax, y: p.y - cay, scaleX: t.scaleX / sx, scaleY: t.scaleY / sy, rotation: t.rotation - l.state.rotation };
}

/** Re-express `child`'s transform (base and keys) from the chain `from` into the chain `to`,
 *  both sampled at one moment, so the child looks the same at that moment. Exact for move,
 *  rotate and uniform scale; skew and 3D tilt of a parent are not carried (same as grouping). */
function reexpress(child: SceneObject, from: WorldChainLink[], to: WorldChainLink[], cax: number, cay: number, time: number): SceneObject {
  const convert = (t: Pose): Pose => {
    let p = t;
    for (const l of from) p = outOf(l, p, cax, cay);
    for (let i = to.length - 1; i >= 0; i--) p = into(to[i], p, cax, cay);
    return p;
  };
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  const nowPose = convert(sampleObject(child, time));
  const base = { ...child.base };
  const tracks = { ...child.tracks };
  // A parent's rotation mixes x into y, so when only one of them is keyed the other gains keys
  // at the same moments (same easing) to carry the converted motion.
  const xKeys = child.tracks.x ?? [];
  const yKeys = child.tracks.y ?? [];
  const posKeys: Partial<Record<'x' | 'y', Keyframe[]>> = {};
  if (xKeys.length && !yKeys.length) posKeys.y = xKeys.map((k) => ({ ...k, value: 0 }));
  if (yKeys.length && !xKeys.length) posKeys.x = yKeys.map((k) => ({ ...k, value: 0 }));
  for (const prop of TRANSFORM_PROPS) {
    const keys = child.tracks[prop as AnimatableProperty]?.length ? child.tracks[prop as AnimatableProperty] : posKeys[prop as 'x' | 'y'];
    if (keys && keys.length > 0) {
      tracks[prop as AnimatableProperty] = keys.map((k): Keyframe => ({ ...k, value: r(convert(sampleObject(child, k.time))[prop]) }));
    } else {
      base[prop] = r(nowPose[prop]);
    }
  }
  return { ...child, base, tracks };
}

/** Make `childId` follow `targetId` (or follow nothing when `targetId` is null) without moving
 *  on screen at `time`. Null when the link is refused (see `followRefusal`) or changes nothing. */
export function setFollow(
  objects: readonly SceneObject[],
  childId: string,
  targetId: string | null,
  time: number,
  assets?: AssetLookup,
): SceneObject[] | null {
  const child = objects.find((o) => o.id === childId);
  if (!child) return null;
  if ((child.followId ?? null) === targetId) return null;
  if (targetId !== null && followRefusal(objects, childId, targetId)) return null;
  const pivot = chainLink(child, time, assets);
  const from = ancestorLinks(objects, child, time, assets);
  const linked: SceneObject = { ...child };
  if (targetId === null) delete linked.followId;
  else linked.followId = targetId;
  const nextObjects = objects.map((o) => (o.id === childId ? linked : o));
  const to = ancestorLinks(nextObjects, linked, time, assets);
  const moved = reexpress(linked, from, to, pivot.ax, pivot.ay, time);
  return objects.map((o) => (o.id === childId ? moved : o));
}

/** Unlink every follower of an object in `ids`, baking the parent's pose at `time` in so nothing
 *  jumps. Call before deleting those objects. Returns the same array when nothing follows them. */
export function releaseFollows(objects: readonly SceneObject[], ids: Iterable<string>, time: number, assets?: AssetLookup): SceneObject[] {
  const set = new Set(ids);
  let out = objects as SceneObject[];
  for (const o of objects) {
    if (o.followId && set.has(o.followId) && !set.has(o.id)) out = setFollow(out, o.id, null, time, assets) ?? out;
  }
  return out;
}

/** Stop the objects in `ids` from following anything, keeping their place on screen at `time`.
 *  Call before grouping them, dissolving them or moving them where their parent isn't. Returns the
 *  same array when none of them follows anything. */
export function unfollow(objects: readonly SceneObject[], ids: Iterable<string>, time: number, assets?: AssetLookup): SceneObject[] {
  let out = objects as SceneObject[];
  for (const id of ids) {
    if (out.find((o) => o.id === id)?.followId) out = setFollow(out, id, null, time, assets) ?? out;
  }
  return out;
}

/** Before `ids` move into another objects list (a new symbol): unfollow every link that would
 *  cross between the moved objects and the ones left behind. */
export function unfollowAcross(objects: readonly SceneObject[], ids: ReadonlySet<string>, time: number, assets?: AssetLookup): SceneObject[] {
  const crossing = objects.filter((o) => o.followId && ids.has(o.id) !== ids.has(o.followId)).map((o) => o.id);
  return crossing.length ? unfollow(objects, crossing, time, assets) : (objects as SceneObject[]);
}
