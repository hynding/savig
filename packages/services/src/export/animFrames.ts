// Shared frame planning for the lossless animated exporters (APNG and animated WebP, roadmap 17,
// spec 2026-12-15-apng-webp-export): drop frames identical to the one before (their time goes to
// it), and find the changed rectangle so later frames store only what moved.

export interface RgbaImage {
  width: number;
  height: number;
  /** width * height * 4 bytes, straight (not premultiplied) RGBA. */
  pixels: Uint8Array;
}

export interface AnimEncodeOptions {
  /** Frames per second the frames were rendered at (> 0). */
  fps: number;
  /** Times to play: 0 = forever (default). */
  loopCount?: number;
}

export interface PlannedFrame {
  /** Index of the source frame. */
  index: number;
  /** How many source frames it lasts (1 + the identical frames merged into it). */
  span: number;
  /** The changed rectangle against the previous kept frame (the whole canvas for the first). */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The bounding box where `a` and `b` differ, or null when identical. */
export function diffRect(a: Uint8Array, b: Uint8Array, width: number, height: number): { x: number; y: number; width: number; height: number } | null {
  const a32 = new Uint32Array(a.buffer, a.byteOffset, width * height);
  const b32 = new Uint32Array(b.buffer, b.byteOffset, width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let x0 = -1;
    for (let x = 0; x < width; x++) {
      if (a32[row + x] !== b32[row + x]) {
        x0 = x;
        break;
      }
    }
    if (x0 < 0) continue;
    let x1 = x0;
    for (let x = width - 1; x > x0; x--) {
      if (a32[row + x] !== b32[row + x]) {
        x1 = x;
        break;
      }
    }
    if (x0 < minX) minX = x0;
    if (x1 > maxX) maxX = x1;
    if (y < minY) minY = y;
    maxY = y;
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Streaming frame planner: feed frames in order; each call says whether the frame merged into
 *  the previous kept one (identical) or starts a new stored frame, with its changed rectangle
 *  (origin rounded down to a multiple of `align`; animated WebP offsets are even). Keeps only the
 *  previous kept frame in memory. */
export class FramePlanner {
  private prev: Uint8Array | null = null;
  private width = 0;
  private height = 0;
  readonly kept: PlannedFrame[] = [];
  constructor(private readonly align = 1) {}

  add(frame: RgbaImage, index: number): { merged: true } | { merged: false; frame: PlannedFrame; pixels: Uint8Array } {
    if (!this.prev) {
      this.width = frame.width;
      this.height = frame.height;
    }
    if (frame.width !== this.width || frame.height !== this.height || frame.pixels.length !== frame.width * frame.height * 4) {
      throw new Error('every frame must have the same size');
    }
    const cur = aligned(frame.pixels);
    if (!this.prev) {
      this.prev = cur.slice();
      const f: PlannedFrame = { index, span: 1, x: 0, y: 0, width: frame.width, height: frame.height };
      this.kept.push(f);
      return { merged: false, frame: f, pixels: frame.pixels };
    }
    const r = diffRect(this.prev, cur, this.width, this.height);
    if (!r) {
      this.kept[this.kept.length - 1].span++;
      return { merged: true };
    }
    const x = r.x - (r.x % this.align);
    const y = r.y - (r.y % this.align);
    const f: PlannedFrame = { index, span: 1, x, y, width: r.x + r.width - x, height: r.y + r.height - y };
    this.kept.push(f);
    this.prev = cur.slice();
    return { merged: false, frame: f, pixels: cropRgba(frame, f) };
  }
}

/** Which frames to store and where they changed (all at once; see `FramePlanner`). */
export function planFrames(frames: readonly RgbaImage[], align = 1): PlannedFrame[] {
  if (!frames.length) throw new Error('no frames to encode');
  const p = new FramePlanner(align);
  frames.forEach((f, i) => p.add(f, i));
  return p.kept;
}

/** Copy of `src` when its offset breaks Uint32Array alignment. */
function aligned(src: Uint8Array): Uint8Array {
  return src.byteOffset % 4 === 0 ? src : src.slice();
}

/** The rectangle `r` of an RGBA image. */
export function cropRgba(img: RgbaImage, r: { x: number; y: number; width: number; height: number }): Uint8Array {
  if (r.x === 0 && r.y === 0 && r.width === img.width && r.height === img.height) return img.pixels;
  const out = new Uint8Array(r.width * r.height * 4);
  for (let y = 0; y < r.height; y++) {
    const from = ((r.y + y) * img.width + r.x) * 4;
    out.set(img.pixels.subarray(from, from + r.width * 4), y * r.width * 4);
  }
  return out;
}

/** Whole-millisecond durations for frame spans at `fps`, rounded cumulatively so the total stays
 *  true (no drift over long animations). */
export function spanDurationsMs(spans: readonly number[], fps: number): number[] {
  const out: number[] = [];
  let frames = 0;
  let lastMs = 0;
  for (const s of spans) {
    frames += s;
    const ms = Math.round((frames * 1000) / fps);
    out.push(Math.max(1, ms - lastMs));
    lastMs = ms;
  }
  return out;
}

/** Shared validation: positive finite fps, a 0..65535 loop count. */
export function checkAnimOptions(opts: AnimEncodeOptions): { fps: number; loopCount: number } {
  if (!(opts.fps > 0) || !Number.isFinite(opts.fps)) throw new Error('fps must be a positive number');
  const loopCount = opts.loopCount ?? 0;
  if (!Number.isInteger(loopCount) || loopCount < 0 || loopCount > 65535) throw new Error('loopCount must be a whole number 0..65535 (0 = forever)');
  return { fps: opts.fps, loopCount };
}
