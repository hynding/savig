// Automatic shape tween re-bake (spec 2026-11-14-tween-rebake): every commit checks whether the
// edit touched a tweened key's start drawings or its end drawings, in any object list (root,
// each scene, each symbol), and re-bakes those tweens inside the same commit — one undo step,
// no stale morphs. Key-timing edits already re-bake themselves (the layer's key list changed).
import { bakeObjectDrivers, bakeProjectDrivers, bakeSprings, collectReferencedAssetIds, computeProjectDuration, rebakeShapeTweens, staleShapeTweens } from '@savig/engine';
import type { Asset, Project, SceneObject } from '@savig/engine';
import { withMeasuredBreaks } from '@savig/interaction';

/** Drop vector/svg/text assets that `before` referenced and nothing references any more (a
 *  shape tween replaces each drawing's asset with a fresh path asset). */
export function pruneOrphanedAssets(before: Project, next: Project): Project {
  const was = collectReferencedAssetIds(before);
  const now = collectReferencedAssetIds(next);
  const assets = next.assets.filter((a) => a.kind === 'symbol' || a.kind === 'audio' || now.has(a.id) || !was.has(a.id));
  return assets.length === next.assets.length ? next : { ...next, assets };
}

type ListRef = { kind: 'root' } | { kind: 'scene'; id: string } | { kind: 'symbol'; id: string };

function lists(p: Project): Array<{ ref: ListRef; objects: SceneObject[] }> {
  const out: Array<{ ref: ListRef; objects: SceneObject[] }> = [];
  if (p.scenes) for (const s of p.scenes) out.push({ ref: { kind: 'scene', id: s.id }, objects: s.objects });
  else out.push({ ref: { kind: 'root' }, objects: p.objects });
  for (const a of p.assets) if (a.kind === 'symbol') out.push({ ref: { kind: 'symbol', id: a.id }, objects: a.objects });
  return out;
}

/** The object list `ref` names in `p` (empty when it doesn't exist there). */
function listOf(p: Project, ref: ListRef): SceneObject[] {
  if (ref.kind === 'root') return p.objects;
  if (ref.kind === 'scene') return p.scenes?.find((s) => s.id === ref.id)?.objects ?? [];
  const a = p.assets.find((x) => x.id === ref.id);
  return a && a.kind === 'symbol' ? a.objects : [];
}

function writeList(p: Project, ref: ListRef, objects: SceneObject[], assets: Asset[]): Project {
  if (ref.kind === 'root') return { ...p, objects, assets };
  if (ref.kind === 'scene') return { ...p, assets, scenes: p.scenes!.map((s) => (s.id === ref.id ? { ...s, objects } : s)) };
  return { ...p, assets: assets.map((a) => (a.id === ref.id && a.kind === 'symbol' ? { ...a, objects } : a)) };
}

/** `next` with every shape tween the `prev → next` edit left stale re-baked (same object when
 *  nothing is stale). */
export function autoRebakeTweens(prev: Project, next: Project): Project {
  if (prev === next) return next;
  let out = next;
  for (const { ref, objects } of lists(next)) {
    const stale = staleShapeTweens(listOf(prev, ref), objects, prev.assets, next.assets);
    if (stale.length === 0) continue;
    const res = rebakeShapeTweens(listOf(out, ref), out.assets, stale);
    out = writeList(out, ref, res.objects, res.assets);
  }
  return out === next ? next : pruneOrphanedAssets(prev, out);
}

/** Bone springs (spec 2026-11-14-bone-springs): `next` with every sprung bone's baked
 *  follow-through re-simulated when its object list, the fps or the duration changed (root
 *  objects, or each scene). Same object when nothing changed. Springs inside symbols are not
 *  simulated in v1. */
export function autoBakeSprings(prev: Project, next: Project): Project {
  if (prev === next) return next;
  const fps = next.meta.fps;
  const timingChanged = prev.meta.fps !== fps || computeProjectDuration(prev) !== computeProjectDuration(next);
  if (!next.scenes) {
    if (!timingChanged && prev.objects === next.objects) return next;
    const objects = bakeSprings(next.objects, fps, computeProjectDuration(next));
    return objects === next.objects ? next : { ...next, objects };
  }
  let changed = false;
  const scenes = next.scenes.map((s) => {
    const before = prev.scenes?.find((x) => x.id === s.id);
    if (!timingChanged && before?.objects === s.objects && before.duration === s.duration) return s;
    const objects = bakeSprings(s.objects, fps, s.duration);
    if (objects === s.objects) return s;
    changed = true;
    return { ...s, objects };
  });
  return changed ? { ...next, scenes } : next;
}

/** Data and audio drivers (spec 2026-12-14-data-drivers): `next` with every driven track
 *  re-baked when its object changed (a new driver, or an edit to the driven track, which snaps
 *  back), or everywhere when a data table or the fps changed. Same object when nothing changed. */
export function autoBakeDrivers(prev: Project, next: Project): Project {
  if (prev === next) return next;
  const tablesChanged =
    prev.meta.fps !== next.meta.fps ||
    next.assets.some((a) => a.kind === 'data' && prev.assets.find((b) => b.id === a.id) !== a) ||
    prev.assets.some((a) => a.kind === 'data' && !next.assets.some((b) => b.id === a.id));
  if (tablesChanged) return bakeProjectDrivers(next);
  let out = next;
  for (const { ref, objects } of lists(next)) {
    const before = listOf(prev, ref);
    if (before === objects) continue;
    const byId = new Map(before.map((o) => [o.id, o] as const));
    let changed = false;
    const baked = objects.map((o) => {
      if (!o.drivers || byId.get(o.id) === o) return o;
      const b = bakeObjectDrivers(o, next.assets, next.meta.fps);
      if (b !== o) changed = true;
      return b;
    });
    if (changed) out = writeList(out, ref, baked, out.assets);
  }
  return out;
}

/** Rich text (roadmap 17): every text asset the commit changed gets its wrapped line breaks
 *  re-measured with the registered fonts, so `breaks` always matches content, style and width
 *  (one undo step with the edit). Untouched assets are skipped, so commits stay cheap. */
export function autoBakeTextBreaks(prev: Project, next: Project): Project {
  if (prev.assets === next.assets) return next;
  const before = new Map(prev.assets.map((a) => [a.id, a]));
  let changed = false;
  const assets = next.assets.map((a) => {
    if (a.kind !== 'text' || before.get(a.id) === a) return a;
    if (a.width === undefined && a.breaks === undefined) return a;
    const baked = withMeasuredBreaks(a);
    if (baked !== a) changed = true;
    return baked;
  });
  return changed ? { ...next, assets } : next;
}
