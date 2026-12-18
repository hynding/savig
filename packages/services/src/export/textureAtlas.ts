// Texture atlas export (roadmap 20, spec 2026-12-18-texture-atlas-design): every frame of the
// chosen library symbols, trimmed to its drawn pixels, identical frames stored once, packed into
// one PNG with a TexturePacker "JSON (Hash)" atlas (Phaser, PixiJS and most engines load it).
// Each symbol becomes one named animation whose pivot is the symbol's registration point.
//
// This is the pure half. Rasterizing is platform-specific (browser canvas in the editor, resvg in
// @savig/core/node): both plan with `planTextureAtlas`, render each clip's isolated project at
// its frame times, and hand the pixels to `buildTextureAtlas`, so both produce the same atlas.
import { strToU8, zipSync } from 'fflate';
import { createSceneObject, DEFAULT_TRANSFORM, symbolEffectiveDuration } from '@savig/engine';
import type { Project, SymbolAsset } from '@savig/engine';
import type { RgbaImage } from './animFrames';
import { encodeRgbaPng } from './apng';
import { spriteSheetStem } from './spriteSheet';

export const TEXTURE_ATLAS_MAX_SIDE = 8192;
export const TEXTURE_ATLAS_DEFAULT_SIDE = 4096;
export const TEXTURE_ATLAS_MAX_FPS = 60;
/** Hard cap on rendered frames across every symbol in one atlas. */
export const TEXTURE_ATLAS_MAX_FRAMES = 2000;
export const TEXTURE_ATLAS_SCALE_RANGE = [0.05, 8] as const;
export const TEXTURE_ATLAS_MAX_PADDING = 64;

export interface TextureAtlasOptions {
  /** Library symbols to include, in order; absent or empty = every symbol. */
  symbolIds?: string[];
  /** Frames per second sampled from each symbol's own timeline (1..60; default the project's). */
  fps?: number;
  /** Pixels per symbol unit (default 1). */
  scale?: number;
  /** Empty pixels around and between frames (default 2). */
  padding?: number;
  /** Cut each frame down to its drawn pixels (default true). */
  trim?: boolean;
  /** Store identical frames once (default true). */
  dedupe?: boolean;
  /** Largest atlas side in px (64..8192, default 4096). */
  maxSize?: number;
  /** Round the atlas size up to powers of two (default false). */
  powerOfTwo?: boolean;
}

export interface AtlasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One symbol's animation: what to render and at which times. */
export interface TextureAtlasClip {
  symbolId: string;
  /** Animation name (file-safe, unique in the atlas). */
  name: string;
  /** The part of the symbol's space captured, in symbol units. */
  box: AtlasBox;
  /** Rendered frame size in px. */
  width: number;
  height: number;
  /** Sample times on the symbol's own timeline (seconds). */
  times: number[];
  /** A project that draws just this symbol with the capture box as its artboard. */
  project: Project;
}

export interface TextureAtlasPlan {
  fps: number;
  scale: number;
  padding: number;
  trim: boolean;
  dedupe: boolean;
  maxSize: number;
  powerOfTwo: boolean;
  clips: TextureAtlasClip[];
  frameCount: number;
}

const whole = (v: number | undefined, fallback: number) => (v !== undefined && Number.isFinite(v) ? Math.round(v) : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The id the isolated projects give their one instance. */
export const TEXTURE_ATLAS_INSTANCE_ID = 'savig-atlas-instance';

/** Plan an atlas. `measure` gives the drawn box of a symbol over its frame times (symbol units),
 *  or null when it draws nothing measurable; a margin is added for strokes and filters, which
 *  trimming removes again. Throws on unknown symbols or too many frames. */
export function planTextureAtlas(
  project: Project,
  opts: TextureAtlasOptions,
  measure: (symbol: SymbolAsset, times: number[]) => AtlasBox | null,
): TextureAtlasPlan {
  const fps = clamp(whole(opts.fps, project.meta.fps), 1, TEXTURE_ATLAS_MAX_FPS);
  const scale = clamp(opts.scale !== undefined && Number.isFinite(opts.scale) ? opts.scale : 1, ...TEXTURE_ATLAS_SCALE_RANGE);
  const padding = clamp(whole(opts.padding, 2), 0, TEXTURE_ATLAS_MAX_PADDING);
  const maxSize = clamp(whole(opts.maxSize, TEXTURE_ATLAS_DEFAULT_SIDE), 64, TEXTURE_ATLAS_MAX_SIDE);
  const symbols = project.assets.filter((a): a is SymbolAsset => a.kind === 'symbol');
  const ids = opts.symbolIds?.length ? opts.symbolIds : symbols.map((s) => s.id);
  if (!ids.length) throw new Error('The library has no symbols to put in a texture atlas.');
  const used = new Set<string>();
  let frameCount = 0;
  const clips = [...new Set(ids)].map((id): TextureAtlasClip => {
    const symbol = symbols.find((s) => s.id === id);
    if (!symbol) throw new Error(`No library symbol with id "${id}".`);
    const duration = symbolEffectiveDuration(symbol);
    const count = duration > 0 ? Math.max(1, Math.round(duration * fps)) : 1;
    frameCount += count;
    if (frameCount > TEXTURE_ATLAS_MAX_FRAMES) {
      throw new Error(`A texture atlas holds at most ${TEXTURE_ATLAS_MAX_FRAMES} frames: lower the fps or export fewer symbols.`);
    }
    const times = Array.from({ length: count }, (_, i) => i / fps);
    const drawn = measure(symbol, times) ?? { x: 0, y: 0, width: symbol.width || 1, height: symbol.height || 1 };
    const margin = Math.max(4, 0.1 * Math.max(drawn.width, drawn.height));
    const box = {
      x: Math.floor(drawn.x - margin),
      y: Math.floor(drawn.y - margin),
      width: Math.ceil(drawn.width + 2 * margin),
      height: Math.ceil(drawn.height + 2 * margin),
    };
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    if (width > maxSize || height > maxSize) {
      throw new Error(`"${symbol.name}" is ${width}×${height}px at this scale, over the ${maxSize}px atlas limit: lower the scale.`);
    }
    let name = spriteSheetStem(symbol.name);
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${spriteSheetStem(symbol.name)}-${n}`;
    used.add(name.toLowerCase());
    return { symbolId: id, name, box, width, height, times, project: isolatedSymbolProject(project, symbol, box) };
  });
  return { fps, scale, padding, trim: opts.trim !== false, dedupe: opts.dedupe !== false, maxSize, powerOfTwo: !!opts.powerOfTwo, clips, frameCount };
}

/** A project whose artboard is `box` (symbol units) and whose only object is one instance of
 *  `symbol` with its origin at the box's corner, so frame t shows the symbol's own frame t. */
export function isolatedSymbolProject(project: Project, symbol: SymbolAsset, box: AtlasBox): Project {
  const instance = createSceneObject(symbol.id, {
    id: TEXTURE_ATLAS_INSTANCE_ID,
    name: symbol.name,
    base: { ...DEFAULT_TRANSFORM, x: -box.x, y: -box.y },
  });
  return {
    meta: { ...project.meta, width: box.width, height: box.height },
    assets: project.assets,
    objects: [instance],
    audioClips: [],
    ...(project.libraryFolders ? { libraryFolders: project.libraryFolders } : {}),
    ...(project.swatches ? { swatches: project.swatches } : {}),
    ...(project.eases ? { eases: project.eases } : {}),
  };
}

export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextureAtlasFrame {
  frame: AtlasRect;
  rotated: false;
  trimmed: boolean;
  spriteSourceSize: AtlasRect;
  sourceSize: { w: number; h: number };
  /** The symbol's registration point as a fraction of the source frame. */
  pivot: { x: number; y: number };
  /** Display time in ms (Aseprite convention). */
  duration: number;
}

export interface TextureAtlasJson {
  frames: Record<string, TextureAtlasFrame>;
  animations: Record<string, string[]>;
  meta: {
    app: string;
    version: string;
    image: string;
    format: 'RGBA8888';
    size: { w: number; h: number };
    scale: string;
    fps: number;
    frameTags: { name: string; from: number; to: number; direction: 'forward' }[];
  };
}

export interface TextureAtlasResult {
  png: Uint8Array;
  atlas: TextureAtlasJson;
  width: number;
  height: number;
  /** Frames rendered, and distinct images packed after dedupe. */
  frameCount: number;
  uniqueCount: number;
  /** Plain-language notes, e.g. a symbol whose drawing reaches the capture edge. */
  warnings: string[];
}

/** Bounds of the pixels with any alpha, or null for a fully transparent image. */
export function opaqueBounds(img: RgbaImage): AtlasRect | null {
  const { width, height, pixels } = img;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (pixels[row + x * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function crop(img: RgbaImage, r: AtlasRect): Uint8Array {
  const out = new Uint8Array(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const src = ((r.y + y) * img.width + r.x) * 4;
    out.set(img.pixels.subarray(src, src + r.w * 4), y * r.w * 4);
  }
  return out;
}

function fnv1a(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return h >>> 0;
}

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

/** Shelf-pack `sizes` (already padded) into a bin `binWidth` wide: tallest first, left to right,
 *  a new shelf when a row is full. Returns positions in input order and the used extent. */
export function shelfPack(sizes: readonly { w: number; h: number }[], binWidth: number, padding: number): { at: { x: number; y: number }[]; width: number; height: number } | null {
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].h - sizes[a].h || sizes[b].w - sizes[a].w || a - b);
  const at: { x: number; y: number }[] = new Array(sizes.length);
  let x = padding;
  let y = padding;
  let shelf = 0;
  let width = 0;
  for (const i of order) {
    const { w, h } = sizes[i];
    if (w + 2 * padding > binWidth) return null;
    if (x + w + padding > binWidth) {
      y += shelf + padding;
      x = padding;
      shelf = 0;
    }
    at[i] = { x, y };
    x += w + padding;
    shelf = Math.max(shelf, h);
    width = Math.max(width, x);
  }
  return { at, width, height: y + shelf + padding };
}

/** Pack rendered frames (`frames[c][i]` is clip c's frame i, as planned) into the atlas PNG + JSON. */
export function buildTextureAtlas(plan: TextureAtlasPlan, frames: readonly (readonly RgbaImage[])[], name: string, image = `${spriteSheetStem(name)}.png`): TextureAtlasResult {
  const warnings: string[] = [];
  type Unique = { w: number; h: number; pixels: Uint8Array };
  const uniques: Unique[] = [];
  const byHash = new Map<number, number[]>();
  const entries: { name: string; clip: number; unique: number; trimRect: AtlasRect; source: { w: number; h: number } }[] = [];
  plan.clips.forEach((clip, c) => {
    const list = frames[c] ?? [];
    if (list.length !== clip.times.length) throw new Error(`"${clip.name}" has ${list.length} rendered frames, expected ${clip.times.length}.`);
    const pad = Math.max(4, String(list.length - 1).length);
    let touchesEdge = false;
    list.forEach((img, i) => {
      const bounds = opaqueBounds(img);
      if (bounds && (bounds.x === 0 || bounds.y === 0 || bounds.x + bounds.w === img.width || bounds.y + bounds.h === img.height)) touchesEdge = true;
      const rect = plan.trim ? (bounds ?? { x: 0, y: 0, w: 1, h: 1 }) : { x: 0, y: 0, w: img.width, h: img.height };
      const pixels = crop(img, rect);
      let unique = -1;
      if (plan.dedupe) {
        const key = fnv1a(pixels) ^ (rect.w * 73856093) ^ (rect.h * 19349663);
        const same = byHash.get(key) ?? [];
        unique = same.find((u) => uniques[u].w === rect.w && uniques[u].h === rect.h && uniques[u].pixels.every((b, k) => b === pixels[k])) ?? -1;
        if (unique < 0) {
          unique = uniques.push({ w: rect.w, h: rect.h, pixels }) - 1;
          byHash.set(key, [...same, unique]);
        }
      } else {
        unique = uniques.push({ w: rect.w, h: rect.h, pixels }) - 1;
      }
      entries.push({ name: `${clip.name}_${String(i).padStart(pad, '0')}`, clip: c, unique, trimRect: rect, source: { w: img.width, h: img.height } });
    });
    if (touchesEdge) warnings.push(`"${clip.name}" draws up to the edge of its capture box and may be cut off.`);
  });

  // Try bin widths from the narrowest that fits up to maxSize; keep the squarest result that fits.
  const p = plan.padding;
  const sizes = uniques.map((u) => ({ w: u.w, h: u.h }));
  const widest = Math.max(...sizes.map((s) => s.w)) + 2 * p;
  const area = sizes.reduce((n, s) => n + (s.w + p) * (s.h + p), 0);
  const candidates = new Set<number>();
  for (let w = nextPow2(widest); w <= plan.maxSize; w *= 2) candidates.add(w);
  if (!plan.powerOfTwo) {
    for (let w = Math.max(widest, Math.ceil(Math.sqrt(area))); w <= plan.maxSize; w = Math.ceil(w * 1.15) + 1) candidates.add(w);
    candidates.add(Math.min(plan.maxSize, Math.max(widest, Math.ceil(Math.sqrt(area)))));
  }
  let best: { at: { x: number; y: number }[]; width: number; height: number } | null = null;
  for (const bin of [...candidates].sort((a, b) => a - b)) {
    if (bin < widest) continue;
    const packed = shelfPack(sizes, bin, p);
    if (!packed) continue;
    const width = plan.powerOfTwo ? nextPow2(packed.width) : packed.width;
    const height = plan.powerOfTwo ? nextPow2(packed.height) : packed.height;
    if (width > plan.maxSize || height > plan.maxSize) continue;
    // Squarest first (the longest side decides what a GPU must support), then the smallest area.
    const side = Math.max(width, height);
    const bestSide = best ? Math.max(best.width, best.height) : Infinity;
    if (side < bestSide || (side === bestSide && width * height < best!.width * best!.height)) {
      best = { at: packed.at, width, height };
    }
  }
  if (!best) throw new Error(`The frames don't fit in a ${plan.maxSize}×${plan.maxSize}px atlas: lower the scale or fps, export fewer symbols, or raise the size limit.`);

  const sheet = new Uint8Array(best.width * best.height * 4);
  uniques.forEach((u, i) => {
    const { x, y } = best!.at[i];
    for (let row = 0; row < u.h; row++) sheet.set(u.pixels.subarray(row * u.w * 4, (row + 1) * u.w * 4), ((y + row) * best!.width + x) * 4);
  });

  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  const out: TextureAtlasJson = {
    frames: {},
    animations: {},
    meta: {
      app: 'SaViG',
      version: '1',
      image,
      format: 'RGBA8888',
      size: { w: best.width, h: best.height },
      scale: String(plan.scale),
      fps: plan.fps,
      frameTags: [],
    },
  };
  let index = 0;
  plan.clips.forEach((clip, c) => {
    const mine = entries.filter((e) => e.clip === c);
    out.animations[clip.name] = mine.map((e) => e.name);
    out.meta.frameTags.push({ name: clip.name, from: index, to: index + mine.length - 1, direction: 'forward' });
    index += mine.length;
    for (const e of mine) {
      const pos = best!.at[e.unique];
      out.frames[e.name] = {
        frame: { x: pos.x, y: pos.y, w: e.trimRect.w, h: e.trimRect.h },
        rotated: false,
        trimmed: e.trimRect.x !== 0 || e.trimRect.y !== 0 || e.trimRect.w !== e.source.w || e.trimRect.h !== e.source.h,
        spriteSourceSize: { ...e.trimRect },
        sourceSize: { ...e.source },
        pivot: { x: round4(-clip.box.x / clip.box.width), y: round4(-clip.box.y / clip.box.height) },
        duration: Math.round(1000 / plan.fps),
      };
    }
  });
  return {
    png: encodeRgbaPng({ width: best.width, height: best.height, pixels: sheet }),
    atlas: out,
    width: best.width,
    height: best.height,
    frameCount: entries.length,
    uniqueCount: uniques.length,
    warnings,
  };
}

/** `<stem>.png` + `<stem>.json` in one zip. */
export function zipTextureAtlas(result: Pick<TextureAtlasResult, 'png' | 'atlas'>, name: string): Uint8Array {
  const stem = spriteSheetStem(name);
  return zipSync({ [`${stem}.png`]: result.png, [`${stem}.json`]: strToU8(JSON.stringify(result.atlas, null, 2)) });
}
