/** Ink Bottle (roadmap 19, spec 2026-12-16-modify-shape-design): give a shape or text the
 *  current stroke colour and width, adding a stroke where it had none. Pure; the editor's Ink
 *  Bottle tool and the `applyStroke` agent builder share it. */
import type { Easing, Project, SceneObject, TextAsset, VectorAsset } from './types';
import { isLockedInTree } from './groupTransform';
import { upsertColorKeyframe } from './keyframes';

export interface InkBottleOptions {
  color: string;
  width: number;
  /** Write the colour as a stroke colour keyframe at this time (auto-key). An already animated
   *  stroke colour is always keyed, at `keyAt` or `time`. */
  keyAt?: number;
  time?: number;
  easing?: Easing;
  /** Id for a forked asset when another object draws with the same one. */
  newAssetId?: () => string;
}

export interface InkBottleEdit {
  objects: SceneObject[];
  assets: Project['assets'];
}

export type InkBottleRefusal = 'locked' | 'not-a-shape' | 'missing';

/** Stroke widths the Ink Bottle accepts. */
export const MAX_INK_WIDTH = 200;

/** Apply the Ink Bottle to `objectId` in `project.objects` (the active scene list). */
export function applyInkBottle(project: Project, objectId: string, opts: InkBottleOptions): InkBottleEdit | { refused: InkBottleRefusal } {
  const byId = new Map(project.objects.map((o) => [o.id, o] as const));
  const obj = byId.get(objectId);
  if (!obj) return { refused: 'missing' };
  const found = project.assets.find((a) => a.id === obj.assetId);
  if (!found || (found.kind !== 'vector' && found.kind !== 'text')) return { refused: 'not-a-shape' };
  if (isLockedInTree(obj, byId)) return { refused: 'locked' };
  const width = Math.max(0, Math.min(MAX_INK_WIDTH, Number.isFinite(opts.width) ? opts.width : 1));
  // An asset another object also draws with is forked, so only the clicked shape changes.
  const shared = project.objects.some((o) => o.id !== obj.id && o.assetId === found.id);
  const assetId = shared ? (opts.newAssetId ? opts.newAssetId() : `${found.id}-${obj.id}`) : found.id;
  const animated = !!obj.colorTracks?.stroke?.length;
  const keyed = opts.keyAt !== undefined || animated;
  let next: SceneObject = shared ? { ...obj, assetId } : obj;
  if (keyed) {
    const at = opts.keyAt ?? opts.time ?? 0;
    const stroke = upsertColorKeyframe(obj.colorTracks?.stroke ?? [], { time: at, value: opts.color, easing: opts.easing ?? 'linear' });
    next = { ...next, colorTracks: { ...obj.colorTracks, stroke } };
  }
  if (next.gradientTracks?.stroke) {
    const rest = { ...next.gradientTracks };
    delete rest.stroke;
    next = { ...next, gradientTracks: rest };
    if (Object.keys(rest).length === 0) delete next.gradientTracks;
  }
  let asset: VectorAsset | TextAsset;
  if (found.kind === 'vector') {
    const style = { ...found.style };
    delete style.strokeGradient;
    delete style.strokeSwatch;
    // Keyed: the static colour stays (a stroke that was 'none' still gets one, so there is
    // something to draw before the first key).
    asset = { ...found, id: assetId, style: { ...style, stroke: keyed && found.style.stroke !== 'none' ? found.style.stroke : opts.color, strokeWidth: width } };
  } else {
    const rest = { ...found };
    delete rest.strokeSwatch;
    asset = { ...rest, id: assetId, stroke: keyed && found.stroke ? found.stroke : opts.color, strokeWidth: width };
  }
  const assets = shared ? [...project.assets, asset] : project.assets.map((a) => (a.id === found.id ? asset : a));
  return { objects: project.objects.map((o) => (o.id === obj.id ? next : o)), assets };
}
