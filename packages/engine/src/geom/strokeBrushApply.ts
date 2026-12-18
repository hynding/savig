// Art / pattern brushes (roadmap 20): put a brush on a drawing's stroke. Shared by the editor
// store and @savig/core so both refuse and convert the same way.
import { GEOMETRY_PROPERTIES } from '../project';
import { isLockedInTree } from '../groupTransform';
import { brushSource, isStrokeBrushMode } from './artBrush';
import { convertToStyledPath } from './widthApply';
import type { Asset, SceneObject, StrokeBrush, VectorAsset, VectorStyle } from '../types';

export type StrokeBrushRefusal = 'not-a-drawing' | 'locked' | 'live-boolean' | 'no-stroke' | 'animated-shape' | 'bad-brush' | 'no-drawing' | 'self';

function withoutBrush({ strokeBrush: _strokeBrush, ...rest }: VectorStyle): VectorStyle {
  return rest;
}

/** Set (or with null clear) object `objectId`'s art / pattern brush. A path just takes it on its
 *  asset style; a rect or ellipse becomes a path first (one with an animated size is refused).
 *  The brush drawing must be a library symbol (or drawing) with something drawable in it, and
 *  not the object's own drawing. Clearing never converts. */
export function applyStrokeBrush(
  objects: SceneObject[],
  assets: Asset[],
  objectId: string,
  brush: StrokeBrush | null,
  time: number,
): { objects: SceneObject[]; assets: Asset[] } | { refused: StrokeBrushRefusal } {
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  const obj = byId.get(objectId);
  const asset = obj ? assets.find((a) => a.id === obj.assetId) : undefined;
  if (!obj || obj.isGroup || asset?.kind !== 'vector') return { refused: 'not-a-drawing' };
  if (isLockedInTree(obj, byId)) return { refused: 'locked' };
  if (obj.boolean) return { refused: 'live-boolean' };
  if (!brush) {
    if (!asset.style.strokeBrush) return { objects, assets };
    const cleared: VectorAsset = { ...asset, style: withoutBrush(asset.style) };
    return { objects, assets: assets.map((a) => (a.id === asset.id ? cleared : a)) };
  }
  if (typeof brush.assetId !== 'string' || !isStrokeBrushMode(brush.mode)) return { refused: 'bad-brush' };
  if (brush.assetId === asset.id) return { refused: 'self' };
  if (!brushSource(assets, brush.assetId)) return { refused: 'no-drawing' };
  if (asset.style.stroke === 'none' && !asset.style.strokeGradient) return { refused: 'no-stroke' };
  const clean: StrokeBrush = { assetId: brush.assetId, mode: brush.mode };
  if (brush.scale !== undefined && Number.isFinite(brush.scale) && brush.scale > 0) clean.scale = Math.min(100, Math.max(0.01, brush.scale));
  if (brush.spacing !== undefined && Number.isFinite(brush.spacing)) clean.spacing = Math.min(10000, Math.max(0, brush.spacing));
  if (brush.flip) clean.flip = true;
  const style: VectorStyle = { ...asset.style, strokeBrush: clean };
  if (asset.shapeType === 'path') {
    return { objects, assets: assets.map((a) => (a.id === asset.id ? { ...asset, style } : a)) };
  }
  if (GEOMETRY_PROPERTIES.some((k) => obj.tracks[k]?.length)) return { refused: 'animated-shape' };
  return convertToStyledPath(objects, assets, obj, asset, style, time);
}
