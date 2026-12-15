// Animated PNG encoder (roadmap 17, spec 2026-12-15-apng-webp-export): lossless, full alpha,
// plays in every current browser. Identical frames merge into one longer frame; later frames store
// only the rectangle that changed (dispose none, blend source).
import { zlibSync } from 'fflate';
import { checkAnimOptions, FramePlanner, type AnimEncodeOptions, type PlannedFrame, type RgbaImage } from './animFrames';

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

let CRC_TABLE: Uint32Array | null = null;
function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

const u32 = (...values: number[]) => {
  const b = new Uint8Array(values.length * 4);
  const v = new DataView(b.buffer);
  values.forEach((x, i) => v.setUint32(i * 4, x));
  return b;
};

/** Filtered scanlines (per row the filter with the smallest absolute sum), zlib-compressed. */
export function pngImageData(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  const cand = [new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride)];
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    const up = y > 0 ? row - stride : -1;
    let best = 0;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f];
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const x = pixels[row + i];
        const a = i >= 4 ? pixels[row + i - 4] : 0;
        const b = up >= 0 ? pixels[up + i] : 0;
        const cc = up >= 0 && i >= 4 ? pixels[up + i - 4] : 0;
        let v: number;
        if (f === 0) v = x;
        else if (f === 1) v = x - a;
        else if (f === 2) v = x - b;
        else if (f === 3) v = x - ((a + b) >> 1);
        else {
          const p = a + b - cc;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - cc);
          v = x - (pa <= pb && pa <= pc ? a : pb <= pc ? b : cc);
        }
        v &= 0xff;
        c[i] = v;
        sum += v < 128 ? v : 256 - v;
        if (sum >= bestSum) break;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = f;
      }
    }
    // The early break may have left the winner partial: recompute it fully.
    raw[y * (stride + 1)] = best;
    const dst = y * (stride + 1) + 1;
    for (let i = 0; i < stride; i++) {
      const x = pixels[row + i];
      const a = i >= 4 ? pixels[row + i - 4] : 0;
      const b = up >= 0 ? pixels[up + i] : 0;
      const cc = up >= 0 && i >= 4 ? pixels[up + i - 4] : 0;
      let v: number;
      if (best === 0) v = x;
      else if (best === 1) v = x - a;
      else if (best === 2) v = x - b;
      else if (best === 3) v = x - ((a + b) >> 1);
      else {
        const p = a + b - cc;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - cc);
        v = x - (pa <= pb && pa <= pc ? a : pb <= pc ? b : cc);
      }
      raw[dst + i] = v & 0xff;
    }
  }
  return zlibSync(raw, { level: 9 });
}

function ihdr(width: number, height: number): Uint8Array {
  const b = new Uint8Array(13);
  const v = new DataView(b.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  b.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA, deflate, adaptive filters, no interlace
  return b;
}

/** A still PNG (RGBA 8-bit). */
export function encodeRgbaPng(img: RgbaImage): Uint8Array {
  return concat([PNG_SIGNATURE, chunk('IHDR', ihdr(img.width, img.height)), chunk('IDAT', pngImageData(img.pixels, img.width, img.height)), chunk('IEND', new Uint8Array(0))]);
}

export interface AnimatedImageEncoder {
  /** Add the next frame (all frames the same size). */
  add(frame: RgbaImage): void;
  /** The file. One distinct frame gives a still image. */
  finish(): Uint8Array;
}

/** Streaming APNG encoder: holds only the previous frame and the compressed data. */
export function createApngEncoder(opts: AnimEncodeOptions): AnimatedImageEncoder {
  const { fps, loopCount } = checkAnimOptions(opts);
  const planner = new FramePlanner(1);
  const stored: Array<{ frame: PlannedFrame; data: Uint8Array }> = [];
  let width = 0;
  let height = 0;
  let count = 0;
  return {
    add(img) {
      if (!count) {
        width = img.width;
        height = img.height;
      }
      const r = planner.add(img, count++);
      if (!r.merged) stored.push({ frame: r.frame, data: pngImageData(r.pixels, r.frame.width, r.frame.height) });
    },
    finish() {
      if (!stored.length) throw new Error('no frames to encode');
      const head = [PNG_SIGNATURE, chunk('IHDR', ihdr(width, height))];
      if (stored.length === 1) return concat([...head, chunk('IDAT', stored[0].data), chunk('IEND', new Uint8Array(0))]);
      const parts: Uint8Array[] = [...head, chunk('acTL', u32(stored.length, loopCount))];
      // Exact delays: span/fps seconds when fps is whole, else whole milliseconds.
      const whole = Number.isInteger(fps) && fps <= 65535;
      let seq = 0;
      stored.forEach(({ frame: f, data }, k) => {
        const fc = new Uint8Array(26);
        const fv = new DataView(fc.buffer);
        fv.setUint32(0, seq++);
        fv.setUint32(4, f.width);
        fv.setUint32(8, f.height);
        fv.setUint32(12, f.x);
        fv.setUint32(16, f.y);
        fv.setUint16(20, Math.min(65535, whole ? f.span : Math.round((f.span * 1000) / fps)));
        fv.setUint16(22, whole ? fps : 1000);
        fc[24] = 0; // dispose: none
        fc[25] = 0; // blend: source
        parts.push(chunk('fcTL', fc));
        if (k === 0) parts.push(chunk('IDAT', data));
        else {
          const fd = new Uint8Array(4 + data.length);
          new DataView(fd.buffer).setUint32(0, seq++);
          fd.set(data, 4);
          parts.push(chunk('fdAT', fd));
        }
      });
      parts.push(chunk('IEND', new Uint8Array(0)));
      return concat(parts);
    },
  };
}

/** Encode frames rendered at `fps` as an APNG. One distinct frame gives a still PNG. */
export function encodeApng(frames: readonly RgbaImage[], opts: AnimEncodeOptions): Uint8Array {
  const enc = createApngEncoder(opts);
  for (const f of frames) enc.add(f);
  return enc.finish();
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
