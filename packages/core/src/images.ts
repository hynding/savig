// Bitmap import (spec 2026-11-15-bitmap-import), agent surface: place a PNG / JPEG / GIF / WebP
// image from a data URL (or raw bytes) and mark objects as guides. Root scene, fail loud.
import { buildImageSequence, createSceneObject, DEFAULT_TRANSFORM, newId } from '@savig/engine';
import type { ImageAsset, Project, SceneObject } from '@savig/engine';
import { base64ToBytes, imageDataUrlMime, importImage, sniffImage } from '@savig/services';

export interface ImageOpts {
  /** The picture: a `data:image/(png|jpeg|gif|webp);base64,…` URL, or the file's raw bytes. */
  src: string | Uint8Array;
  /** Top-left of the placed image. */
  x: number;
  y: number;
  /** Displayed size. Omitted = natural size; only one given = the other keeps the aspect ratio.
   *  Applied as scaleX/scaleY so the asset keeps its natural box. */
  width?: number;
  height?: number;
  id?: string;
  name?: string;
  /** Editor-only reference (never exported). */
  guide?: boolean;
}

/** The asset for `src`: bytes go through the editor's importer (sniffed type, natural size); a data
 *  URL must be a safe base64 bitmap URL whose header we can read. */
export function imageAssetFrom(src: string | Uint8Array, id: string, name: string): ImageAsset {
  if (typeof src !== 'string') return { ...importImage(name, src), id, name };
  const mime = imageDataUrlMime(src);
  if (!mime) throw new Error('savig/core: image src must be a base64 data:image/(png|jpeg|gif|webp) URL');
  const info = sniffImage(base64ToBytes(src.slice(src.indexOf(',') + 1)));
  if (!info) throw new Error('savig/core: image src is not a readable PNG, JPEG, GIF or WebP image');
  return { id, kind: 'image', name, mimeType: info.mimeType, dataUrl: src.replace(/^data:[^;]+/, `data:${info.mimeType}`), width: info.width, height: info.height };
}

/** Add a bitmap image object with its top-left at (x, y). Returns the object id; the asset id is
 *  `<id>-asset`. The pivot is the image centre. */
export function addImage(project: Project, opts: ImageOpts): { project: Project; id: string } {
  const id = opts.id ?? newId();
  if (project.objects.some((o) => o.id === id)) throw new Error(`savig/core: object id "${id}" already exists`);
  const name = opts.name ?? 'Image';
  const asset = imageAssetFrom(opts.src, `${id}-asset`, name);
  const sx = opts.width !== undefined ? opts.width / asset.width : undefined;
  const sy = opts.height !== undefined ? opts.height / asset.height : undefined;
  for (const v of [sx, sy]) if (v !== undefined && !(Number.isFinite(v) && v > 0)) throw new Error('savig/core: image width/height must be positive numbers');
  const scaleX = sx ?? sy ?? 1;
  const scaleY = sy ?? sx ?? 1;
  const z = project.objects.reduce((m, o) => (o.parentId ? m : Math.max(m, o.zOrder + 1)), 0);
  // The transform scales about the anchor (the box centre); offset x/y so the SCALED box's top-left
  // lands on (x, y).
  const ax = asset.width / 2;
  const ay = asset.height / 2;
  const obj: SceneObject = {
    ...createSceneObject(asset.id, {
      id,
      name,
      zOrder: z,
      anchorX: ax,
      anchorY: ay,
      base: { ...DEFAULT_TRANSFORM, x: opts.x - ax + ax * scaleX, y: opts.y - ay + ay * scaleY, scaleX, scaleY },
    }),
    ...(opts.guide ? { guide: true } : {}),
  };
  return { project: { ...project, assets: [...project.assets, asset], objects: [...project.objects, obj] }, id };
}

/** Make objects guides (shown in the editor, left out of every export) or ordinary again. */
export function setGuide(project: Project, ids: string[], guide = true): Project {
  const want = new Set(ids);
  for (const id of want) if (!project.objects.some((o) => o.id === id)) throw new Error(`savig/core: no object "${id}"`);
  return {
    ...project,
    objects: project.objects.map((o) => {
      if (!want.has(o.id)) return o;
      if (guide) return { ...o, guide: true };
      const rest = { ...o };
      delete rest.guide;
      return rest;
    }),
  };
}

export interface ImageSequenceInput {
  /** The pictures in play order: data URLs or raw bytes. */
  frames: Array<string | Uint8Array>;
  /** Top-left of every picture. Default: the first picture centred on the artboard. */
  x?: number;
  y?: number;
  /** Frames each picture holds (2 = "on twos"). Default 1. */
  hold?: number;
  /** First key time (seconds). Default 0. */
  start?: number;
  id?: string;
  name?: string;
}

/** Image-sequence import (spec 2026-11-16-image-sequence): a frame-by-frame layer with one key per
 *  picture. Returns the layer id; frame objects are `<id>-f<i>`, assets `<id>-f<i>-asset`. */
export function addImageSequence(project: Project, input: ImageSequenceInput): { project: Project; id: string } {
  if (!Array.isArray(input.frames) || input.frames.length === 0) throw new Error('savig/core: an image sequence needs at least one frame');
  const id = input.id ?? newId();
  if (project.objects.some((o) => o.id === id)) throw new Error(`savig/core: object id "${id}" already exists`);
  const name = input.name ?? 'Image Sequence';
  const assets = input.frames.map((src, i) => imageAssetFrom(src, `${id}-f${i}-asset`, `${name} ${i + 1}`));
  const first = assets[0];
  const z = project.objects.reduce((m, o) => (o.parentId ? m : Math.max(m, o.zOrder + 1)), 0);
  const { layer, objects } = buildImageSequence(assets, {
    fps: project.meta.fps,
    start: input.start,
    hold: input.hold,
    x: input.x ?? (project.meta.width - first.width) / 2,
    y: input.y ?? (project.meta.height - first.height) / 2,
    zOrder: z,
    name,
    layerId: id,
  });
  return { project: { ...project, assets: [...project.assets, ...assets], objects: [...project.objects, layer, ...objects] }, id };
}

export interface VideoReferenceInput extends Omit<ImageSequenceInput, 'frames'> {
  /** Decoded pictures in play order (see core/node `decodeVideo`). */
  frames: Array<string | Uint8Array>;
  /** Reference only (default true): a guide layer, drawn in the editor and never exported. */
  guide?: boolean;
  /** The clip's sound as a WAV, placed as an audio clip at `start`. */
  audio?: { bytes: Uint8Array; duration: number; name?: string };
}

/** Video reference import (roadmap 18, spec 2026-12-16-video-import): decoded pictures become a
 *  frame layer (like addImageSequence), a guide by default, plus the sound as an audio asset
 *  `<id>-audio` and a clip. The caller keeps `binaries` with the saved file. */
export function addVideoReference(project: Project, input: VideoReferenceInput): { project: Project; id: string; audioAssetId?: string; binaries?: Record<string, Uint8Array> } {
  const added = addImageSequence(project, input);
  const guide = input.guide ?? true;
  let next = guide ? setGuide(added.project, [added.id], true) : added.project;
  if (!input.audio) return { project: next, id: added.id };
  const audioAssetId = `${added.id}-audio`;
  if (next.assets.some((a) => a.id === audioAssetId)) throw new Error(`savig/core: asset id "${audioAssetId}" already exists`);
  const duration = Math.max(0, input.audio.duration);
  next = {
    ...next,
    assets: [...next.assets, { id: audioAssetId, kind: 'audio', name: input.audio.name ?? `${input.name ?? 'Video'} sound`, mimeType: 'audio/wav', duration }],
    audioClips: [...next.audioClips, { id: `${added.id}-clip`, assetId: audioAssetId, startTime: input.start ?? 0, inPoint: 0, outPoint: duration, volume: 1 }],
  };
  return { project: next, id: added.id, audioAssetId, binaries: { [audioAssetId]: input.audio.bytes } };
}
