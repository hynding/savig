// Bitmap fills (roadmap 18, spec 2026-12-16-bitmap-fills-design): a vector shape's fill tiles a
// library picture. Rendered as an SVG <pattern> in the shape's local space, under the same
// `savig-grad-<renderId>-fill` id a gradient fill uses, so the shape markup and the runtime's
// "paint is a url(#…), leave it alone" rule need no new case.
import { fmt } from './transform';
import { escapeAttr } from './svgAttr';
import type { Asset, BitmapFill, ImageAsset, Project, VectorAsset } from './types';

export const BITMAP_FILL_SCALE_MIN = 0.01;
export const BITMAP_FILL_SCALE_MAX = 100;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A well-formed bitmap fill (the picture may still be missing; see `resolveBitmapFill`). */
export function isBitmapFill(v: unknown): v is BitmapFill {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.imageId === 'string' && o.imageId.length > 0 &&
    (o.x === undefined || finite(o.x)) &&
    (o.y === undefined || finite(o.y)) &&
    (o.rotation === undefined || finite(o.rotation)) &&
    (o.scale === undefined || (finite(o.scale) && o.scale >= BITMAP_FILL_SCALE_MIN && o.scale <= BITMAP_FILL_SCALE_MAX))
  );
}

/** The bitmap fill of a vector asset and its picture, or null when there is none or the picture
 *  is gone (the shape then paints its plain fill). */
export function resolveBitmapFill(asset: Asset | undefined, assets: readonly Asset[] | ReadonlyMap<string, Asset>): { fill: BitmapFill; image: ImageAsset } | null {
  if (!asset || asset.kind !== 'vector' || !asset.style.fillBitmap) return null;
  const id = asset.style.fillBitmap.imageId;
  const image = 'get' in assets ? (assets as ReadonlyMap<string, Asset>).get(id) : (assets as readonly Asset[]).find((a) => a.id === id);
  return image?.kind === 'image' ? { fill: asset.style.fillBitmap, image } : null;
}

/** The `patternTransform` value, or '' for the identity. */
export function bitmapFillTransform(f: BitmapFill): string {
  const parts: string[] = [];
  if ((f.x ?? 0) !== 0 || (f.y ?? 0) !== 0) parts.push(`translate(${fmt(f.x ?? 0)} ${fmt(f.y ?? 0)})`);
  if ((f.rotation ?? 0) !== 0) parts.push(`rotate(${fmt(f.rotation!)})`);
  if ((f.scale ?? 1) !== 1) parts.push(`scale(${fmt(f.scale!)})`);
  return parts.join(' ');
}

/** The `<pattern>` def for a bitmap fill. */
export function bitmapFillToSvg(id: string, f: BitmapFill, image: ImageAsset): string {
  const w = fmt(image.width);
  const h = fmt(image.height);
  const tf = bitmapFillTransform(f);
  const pixel = image.smoothing === false ? ' image-rendering="pixelated"' : '';
  return (
    `<pattern id="${escapeAttr(id)}" patternUnits="userSpaceOnUse" width="${w}" height="${h}"${tf ? ` patternTransform="${tf}"` : ''}>` +
    `<image href="${escapeAttr(image.dataUrl)}" width="${w}" height="${h}" preserveAspectRatio="none"${pixel}/>` +
    `</pattern>`
  );
}

/** The pictures a (vector) asset fills with. */
export function bitmapFillRefs(asset: Asset | undefined): string[] {
  return asset?.kind === 'vector' && asset.style.fillBitmap ? [asset.style.fillBitmap.imageId] : [];
}

/** Set (or with `null` clear) a vector asset's bitmap fill. Throws for a missing picture. */
export function setBitmapFill(project: Project, assetId: string, fill: BitmapFill | null): Project {
  const asset = project.assets.find((a): a is VectorAsset => a.id === assetId && a.kind === 'vector');
  if (!asset) throw new Error(`no shape asset "${assetId}"`);
  if (fill) {
    if (!project.assets.some((a) => a.id === fill.imageId && a.kind === 'image')) throw new Error(`no bitmap "${fill.imageId}"`);
    if (!isBitmapFill(fill)) throw new Error('bad bitmap fill (scale must be 0.01..100, numbers finite)');
  }
  const style = { ...asset.style };
  if (fill) {
    const clean: BitmapFill = { imageId: fill.imageId };
    if (fill.x) clean.x = fill.x;
    if (fill.y) clean.y = fill.y;
    if (fill.rotation) clean.rotation = fill.rotation;
    if (fill.scale !== undefined && fill.scale !== 1) clean.scale = fill.scale;
    style.fillBitmap = clean;
  } else delete style.fillBitmap;
  return { ...project, assets: project.assets.map((a) => (a === asset ? { ...asset, style } : a)) };
}
