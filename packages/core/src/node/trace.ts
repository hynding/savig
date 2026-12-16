/** Trace Bitmap for agents (spec 2026-11-18-trace-bitmap, slice 2): decode an image asset's pixels
 *  with resvg (PNG / JPEG / GIF / WebP, no browser needed) and trace it with the same engine
 *  `traceBitmap` + `applyTrace` the editor uses. Root scene, fail loud. */
import { Resvg } from '@resvg/resvg-js';
import { applyTrace, magicWandProject, newId, traceBitmap, wandRegion } from '@savig/engine';
import type { ImageAsset, Project, RasterImage, TraceOptions, WandFill, WandOptions } from '@savig/engine';

/** Longest traced side in pixels (larger pictures are traced from a scaled copy). */
export const TRACE_MAX_SIDE = 1024;

/** Decode `asset` to RGBA, scaled down so its longest side is at most `maxSide`. */
export function decodeImageAsset(asset: ImageAsset, maxSide = TRACE_MAX_SIDE): RasterImage {
  const k = Math.min(1, maxSide / Math.max(asset.width, asset.height));
  const w = Math.max(1, Math.round(asset.width * k));
  const h = Math.max(1, Math.round(asset.height * k));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${asset.width} ${asset.height}">` +
    `<image width="${asset.width}" height="${asset.height}" preserveAspectRatio="none" xlink:href="${asset.dataUrl}"/></svg>`;
  const img = new Resvg(svg, { fitTo: { mode: 'original' } }).render();
  return { width: img.width, height: img.height, data: new Uint8Array(img.pixels) };
}

/** Replace image object `id` with its trace: a same-id group of filled drawings, one per color. */
export function traceImageObject(project: Project, id: string, options: TraceOptions = {}): Project {
  const obj = project.objects.find((o) => o.id === id);
  if (!obj) throw new Error(`savig/core: no object "${id}"`);
  const asset = project.assets.find((a) => a.id === obj.assetId);
  if (obj.isGroup || asset?.kind !== 'image') throw new Error(`savig/core: "${id}" is not an imported picture`);
  if (options.colors !== undefined && !(Number.isFinite(options.colors) && options.colors >= 2 && options.colors <= 64)) {
    throw new Error(`savig/core: colors must be 2–64 (got ${options.colors})`);
  }
  if (options.minArea !== undefined && !(Number.isFinite(options.minArea) && options.minArea >= 0)) {
    throw new Error(`savig/core: minArea must be 0 or more pixels (got ${options.minArea})`);
  }
  const raster = decodeImageAsset(asset);
  const regions = traceBitmap(raster, { ...options, pixelSize: asset.width / raster.width });
  const r = applyTrace(project.objects, project.assets, id, regions);
  if ('refused' in r) {
    const why = { 'not-an-image': 'is not an imported picture', locked: 'is locked', empty: 'traced to nothing (empty or fully transparent)' }[r.refused];
    throw new Error(`savig/core: "${id}" ${why}`);
  }
  return { ...project, objects: r.objects, assets: r.assets };
}

export interface MagicWandInput extends Pick<WandOptions, 'tolerance' | 'contiguous' | 'curveFit'> {
  /** The clicked pixel, in the picture's own pixels (0,0 = its top-left). */
  x: number;
  y: number;
  /** 'picture' (default): the cutout is filled with the picture; 'color': its average color. */
  fill?: WandFill;
  /** Ids for the new object and its shape asset. */
  id?: string;
}

/** Magic Wand (roadmap 18): cut the area of similar color around pixel (x, y) out of image object
 *  `objectId` as a new shape just above it (same transform and animation). Returns its id. */
export function magicWandObject(project: Project, objectId: string, input: MagicWandInput): { project: Project; id: string; area: number; color: string } {
  const obj = project.objects.find((o) => o.id === objectId);
  const asset = obj ? project.assets.find((a) => a.id === obj.assetId) : undefined;
  if (!obj || obj.isGroup || asset?.kind !== 'image') throw new Error(`savig/core: "${objectId}" is not an imported picture`);
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || input.x < 0 || input.y < 0 || input.x >= asset.width || input.y >= asset.height) {
    throw new Error(`savig/core: (${input.x}, ${input.y}) is outside the ${asset.width}×${asset.height} picture`);
  }
  if (input.tolerance !== undefined && !(Number.isFinite(input.tolerance) && input.tolerance >= 0 && input.tolerance <= 100)) {
    throw new Error(`savig/core: tolerance must be 0–100 (got ${input.tolerance})`);
  }
  if (input.fill !== undefined && input.fill !== 'picture' && input.fill !== 'color') throw new Error('savig/core: fill must be "picture" or "color"');
  const id = input.id ?? newId();
  if (project.objects.some((o) => o.id === id) || project.assets.some((a) => a.id === `${id}-asset`)) throw new Error(`savig/core: id "${id}" is taken`);
  const raster = decodeImageAsset(asset);
  const px = asset.width / raster.width;
  const region = wandRegion(raster, input.x / px, input.y / px, { tolerance: input.tolerance, contiguous: input.contiguous, curveFit: input.curveFit, pixelSize: px });
  const r = magicWandProject(project, objectId, region, { fill: input.fill, id, assetId: `${id}-asset` });
  if ('refused' in r) {
    const why = { 'not-an-image': 'is not an imported picture', locked: 'is locked', empty: 'has nothing to cut out there' }[r.refused];
    throw new Error(`savig/core: "${objectId}" ${why}`);
  }
  return { ...r, area: Math.round(region!.area * px * px), color: region!.color };
}
