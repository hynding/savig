// Magic Wand (roadmap 18, spec 2026-12-16-magic-wand-design): click a placed picture to cut out
// the region of similar color as a new shape, laid exactly over the picture. The shape takes the
// picture's place in the layer stack (just above it), its transform and animation, and is filled
// with the picture itself (a bitmap fill, so it shows the same pixels) or the region's average color.
import { isLockedInTree, mapPoint, parentGroupOf } from './groupTransform';
import { sampleObject } from './sample';
import type { TracedRegion } from './geom/trace';
import type { Asset, ImageAsset, PathPoint, Project, SceneObject, VectorAsset } from './types';

export type WandFill = 'picture' | 'color';
export type WandRefusal = 'not-an-image' | 'locked' | 'empty';

/** The image object's anchor in its own pixel units. */
function imageAnchor(obj: SceneObject, img: ImageAsset): { ax: number; ay: number } {
  return obj.anchorMode === 'fraction' ? { ax: obj.anchorX * img.width, ay: obj.anchorY * img.height } : { ax: obj.anchorX, ay: obj.anchorY };
}

/** Map a point in `objects`' space (the Stage / scope coordinates) into `obj`'s own local space at
 *  `time`, through its group ancestors. Null when the transform is degenerate. */
export function pointToObjectLocal(objects: readonly SceneObject[], obj: SceneObject, ax: number, ay: number, p: PathPoint, time: number): PathPoint | null {
  const toWorld = (q: PathPoint) => {
    let r = mapPoint(sampleObject(obj, time), ax, ay, q.x, q.y);
    let cur = parentGroupOf(objects as SceneObject[], obj);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      r = mapPoint(sampleObject(cur, time), cur.anchorX, cur.anchorY, r.x, r.y);
      cur = parentGroupOf(objects as SceneObject[], cur);
    }
    return r;
  };
  // The chain is affine: recover A·q + b from three points and invert it.
  const o = toWorld({ x: 0, y: 0 });
  const ex = toWorld({ x: 1, y: 0 });
  const ey = toWorld({ x: 0, y: 1 });
  const a = ex.x - o.x, b = ex.y - o.y, c = ey.x - o.x, d = ey.y - o.y;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const dx = p.x - o.x, dy = p.y - o.y;
  return { x: (d * dx - c * dy) / det, y: (-b * dx + a * dy) / det };
}

/** Where (in the picture's own pixels) a Stage point lands on image object `objectId`, or null
 *  when it isn't a visible picture or the point is off it. */
export function wandPixelAt(objects: readonly SceneObject[], assets: readonly Asset[], objectId: string, p: PathPoint, time: number): PathPoint | null {
  const obj = objects.find((o) => o.id === objectId);
  const img = obj ? assets.find((a) => a.id === obj.assetId) : undefined;
  if (!obj || obj.isGroup || img?.kind !== 'image') return null;
  const { ax, ay } = imageAnchor(obj, img);
  const q = pointToObjectLocal(objects, obj, ax, ay, p, time);
  if (!q || q.x < 0 || q.y < 0 || q.x >= img.width || q.y >= img.height) return null;
  return q;
}

/** Add the wand's cut-out of image object `objectId` (region in the picture's pixel units) as a
 *  new drawing just above it. Returns the new object's id. */
export function applyMagicWand(
  objects: SceneObject[],
  assets: Asset[],
  objectId: string,
  region: TracedRegion | null,
  opts: { fill?: WandFill; id: string; assetId: string },
): { objects: SceneObject[]; assets: Asset[]; id: string } | { refused: WandRefusal } {
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  const obj = byId.get(objectId);
  const img = obj ? assets.find((a) => a.id === obj.assetId) : undefined;
  if (!obj || obj.isGroup || img?.kind !== 'image') return { refused: 'not-an-image' };
  if (isLockedInTree(obj, byId)) return { refused: 'locked' };
  if (!region) return { refused: 'empty' };
  const picture = (opts.fill ?? 'picture') === 'picture';
  const asset: VectorAsset = {
    id: opts.assetId,
    kind: 'vector',
    name: `${img.name} cutout`,
    shapeType: 'path',
    style: { fill: region.color, stroke: 'none', strokeWidth: 0, ...(picture ? { fillBitmap: { imageId: img.id } } : {}) },
    path: region.path,
    ...(region.rings.length ? { compoundRings: region.rings } : {}),
  };
  const { ax, ay } = imageAnchor(obj, img);
  const cut: SceneObject = {
    id: opts.id,
    name: `${obj.name} cutout`,
    assetId: asset.id,
    zOrder: obj.zOrder + 1,
    anchorX: ax,
    anchorY: ay,
    base: { ...obj.base },
    tracks: JSON.parse(JSON.stringify(obj.tracks)) as SceneObject['tracks'],
    ...(obj.parentId !== undefined ? { parentId: obj.parentId } : {}),
    ...(obj.maskedBy !== undefined ? { maskedBy: obj.maskedBy } : {}),
    ...(obj.frameKeyId !== undefined ? { frameKeyId: obj.frameKeyId } : {}),
  };
  // Everything stacked above the picture moves up one to make room.
  const out = objects.map((o) => (o.zOrder > obj.zOrder ? { ...o, zOrder: o.zOrder + 1 } : o));
  out.splice(out.findIndex((o) => o.id === obj.id) + 1, 0, cut);
  return { objects: out, assets: [...assets, asset], id: cut.id };
}

/** Convenience for agents: the root-scene version on a whole project. */
export function magicWandProject(project: Project, objectId: string, region: TracedRegion | null, opts: { fill?: WandFill; id: string; assetId: string }): { project: Project; id: string } | { refused: WandRefusal } {
  const r = applyMagicWand(project.objects, project.assets, objectId, region, opts);
  return 'refused' in r ? r : { project: { ...project, objects: r.objects, assets: r.assets }, id: r.id };
}
