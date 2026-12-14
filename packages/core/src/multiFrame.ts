/** Headless Edit Multiple Frames (roadmap 16): move, scale and rotate the drawings of a
 *  frame-by-frame layer across a range of frames together, as selecting them all in the editor's
 *  Multi-frame mode and transforming the selection does. Fail loud. */
import { frameDrawingsInSpan, sampleObject } from '@savig/engine';
import type { Keyframe, Project, SceneObject } from '@savig/engine';
import { groupBBox, objectAABB, resolveObjectAnchor, type AABB } from '@savig/interaction';

export interface TransformFramesInput {
  /** 1-based frames, inclusive (defaults: the whole layer). */
  first?: number;
  last?: number;
  /** Move by (dx, dy) in the layer's coordinates. */
  dx?: number;
  dy?: number;
  /** Uniform scale factor (default 1) and rotation in degrees (default 0) about the origin. */
  scale?: number;
  rotation?: number;
  /** Pivot for scale / rotation (default: the centre of the drawings' combined box). */
  originX?: number;
  originY?: number;
}

const num = (v: unknown, name: string, fallback: number): number => {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`savig/core: ${name} must be a number`);
  return v;
};

const mapKeys = (keys: Keyframe[] | undefined, f: (v: number) => number) =>
  keys?.map((k) => (typeof k.value === 'number' ? { ...k, value: f(k.value) } : k));

/** Transform every drawing of `layerId` exposed in frames first..last; returns their ids. */
export function transformFrames(project: Project, layerId: string, input: TransformFramesInput): { project: Project; ids: string[] } {
  const layer = project.objects.find((o) => o.id === layerId);
  if (!layer) throw new Error(`savig/core: no object with id "${layerId}"`);
  if (!layer.frames) throw new Error(`savig/core: "${layerId}" is not a frame-by-frame layer`);
  const fps = project.meta.fps;
  const total = Math.max(1, Math.ceil(layer.frames.end * fps - 1e-6));
  const first = Math.round(num(input.first, 'first', 1));
  const last = Math.round(num(input.last, 'last', total));
  if (first < 1 || last < first) throw new Error('savig/core: frames need 1 <= first <= last');
  const dx = num(input.dx, 'dx', 0);
  const dy = num(input.dy, 'dy', 0);
  const k = num(input.scale, 'scale', 1);
  if (!(k > 0)) throw new Error('savig/core: scale must be positive');
  const theta = num(input.rotation, 'rotation', 0);
  const inRange = frameDrawingsInSpan(project.objects, (first - 1) / fps, last / fps);
  const drawings = project.objects.filter((o) => o.parentId === layerId && inRange.has(o.id));
  if (drawings.length === 0) throw new Error(`savig/core: "${layerId}" has no drawings in frames ${first}-${last}`);
  const keyTime = new Map(layer.frames.keys.map((key) => [key.id, key.time] as const));
  const assetOf = (o: SceneObject) => project.assets.find((a) => a.id === o.assetId);
  let origin = { x: 0, y: 0 };
  if (input.originX !== undefined || input.originY !== undefined) {
    origin = { x: num(input.originX, 'originX', 0), y: num(input.originY, 'originY', 0) };
  } else {
    const boxes = drawings.map((o) => objectAABB(o, assetOf(o), keyTime.get(o.frameKeyId ?? '') ?? 0)).filter((b): b is AABB => !!b);
    const box = groupBBox(boxes);
    if (box) origin = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  }
  const rad = (theta * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ids = new Set(drawings.map((d) => d.id));
  const objects = project.objects.map((o) => {
    if (!ids.has(o.id)) return o;
    const asset = assetOf(o);
    const r = resolveObjectAnchor(o, asset, sampleObject(o, keyTime.get(o.frameKeyId ?? '') ?? 0, asset?.kind === 'vector' ? asset.primitive : undefined));
    const a = r ? { x: r.anchorX, y: r.anchorY } : { x: o.anchorX, y: o.anchorY };
    // Each drawing's pivot point moves like a point of the whole set; the drawing turns and
    // scales about its own pivot by the same amounts, which together equal turning and scaling
    // the whole set about the origin.
    const move = (x: number, y: number) => {
      const px = x + a.x - origin.x;
      const py = y + a.y - origin.y;
      return { x: origin.x + k * (cos * px - sin * py) + dx - a.x, y: origin.y + k * (sin * px + cos * py) + dy - a.y };
    };
    const b = move(o.base.x, o.base.y);
    const next: SceneObject = {
      ...o,
      base: { ...o.base, x: b.x, y: b.y, rotation: o.base.rotation + theta, scaleX: o.base.scaleX * k, scaleY: o.base.scaleY * k },
    };
    const tracks = { ...o.tracks };
    if (tracks.x || tracks.y) {
      // Keyed positions: shift by how far the base pivot moved (exact for a pure move).
      const ox = b.x - o.base.x;
      const oy = b.y - o.base.y;
      if (tracks.x) tracks.x = mapKeys(tracks.x, (v) => v + ox);
      if (tracks.y) tracks.y = mapKeys(tracks.y, (v) => v + oy);
    }
    if (tracks.rotation && theta) tracks.rotation = mapKeys(tracks.rotation, (v) => v + theta);
    if (k !== 1) {
      if (tracks.scaleX) tracks.scaleX = mapKeys(tracks.scaleX, (v) => v * k);
      if (tracks.scaleY) tracks.scaleY = mapKeys(tracks.scaleY, (v) => v * k);
    }
    next.tracks = tracks;
    return next;
  });
  return { project: { ...project, objects }, ids: [...ids] };
}
