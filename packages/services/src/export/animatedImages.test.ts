// APNG + animated WebP encoders (roadmap 17, spec 2026-12-15-apng-webp-export). APNG frames are
// decoded here and compared pixel for pixel; WebP files are checked structurally (the e2e decodes
// them in the browser).
import { describe, expect, it } from 'vitest';
import { unzlibSync } from 'fflate';
import { diffRect, planFrames, spanDurationsMs, type RgbaImage } from './animFrames';
import { encodeApng, encodeRgbaPng } from './apng';
import { canonicalCodes, codeLengths, encodeAnimatedWebp, encodeWebp, prefixEncode } from './webp';

function img(w: number, h: number, f: (x: number, y: number) => [number, number, number, number]): RgbaImage {
  const p = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set(f(x, y), (y * w + x) * 4);
  return { width: w, height: h, pixels: p };
}
/** A red 4-px-wide bar at x = 2 + 3k on a transparent 20x10 canvas. */
const bar = (k: number) => img(20, 10, (x) => (x >= 2 + 3 * k && x < 6 + 3 * k ? [255, 0, 0, 255] : [0, 0, 0, 0]));

/** Minimal APNG reader: canvas frames after each fcTL (dispose none, blend source). */
function decodeApng(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset);
  let o = 8;
  let width = 0;
  let height = 0;
  let plays = -1;
  const frames: { pixels: Uint8Array; delay: number }[] = [];
  let canvas = new Uint8Array(0);
  let fc: { w: number; h: number; x: number; y: number; delay: number } | null = null;
  let data: Uint8Array[] = [];
  const flush = () => {
    if (!fc) return;
    const raw = unzlibSync(concatAll(data));
    const stride = fc.w * 4;
    const out = new Uint8Array(stride * fc.h);
    for (let y = 0; y < fc.h; y++) {
      const t = raw[y * (stride + 1)];
      for (let i = 0; i < stride; i++) {
        const xv = raw[y * (stride + 1) + 1 + i];
        const a = i >= 4 ? out[y * stride + i - 4] : 0;
        const b = y > 0 ? out[(y - 1) * stride + i] : 0;
        const c = y > 0 && i >= 4 ? out[(y - 1) * stride + i - 4] : 0;
        const p = a + b - c;
        const pred = t === 0 ? 0 : t === 1 ? a : t === 2 ? b : t === 3 ? (a + b) >> 1 : Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
        out[y * stride + i] = (xv + pred) & 0xff;
      }
    }
    for (let y = 0; y < fc.h; y++) canvas.set(out.subarray(y * stride, (y + 1) * stride), ((fc.y + y) * width + fc.x) * 4);
    frames.push({ pixels: canvas.slice(), delay: fc.delay });
    data = [];
    fc = null;
  };
  for (;;) {
    const len = v.getUint32(o);
    const type = String.fromCharCode(...bytes.subarray(o + 4, o + 8));
    const body = bytes.subarray(o + 8, o + 8 + len);
    const bv = new DataView(body.buffer, body.byteOffset);
    if (type === 'IHDR') {
      width = bv.getUint32(0);
      height = bv.getUint32(4);
      canvas = new Uint8Array(width * height * 4);
    } else if (type === 'acTL') plays = bv.getUint32(4);
    else if (type === 'fcTL') {
      flush();
      fc = { w: bv.getUint32(4), h: bv.getUint32(8), x: bv.getUint32(12), y: bv.getUint32(16), delay: bv.getUint16(20) / bv.getUint16(22) };
    } else if (type === 'IDAT') {
      if (!fc) fc = { w: width, h: height, x: 0, y: 0, delay: 0 };
      data.push(body);
    } else if (type === 'fdAT') data.push(body.subarray(4));
    else if (type === 'IEND') {
      flush();
      break;
    }
    o += 12 + len;
  }
  return { width, height, plays, frames };
}
const concatAll = (a: Uint8Array[]) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of a) {
    out.set(x, o);
    o += x.length;
  }
  return out;
};

describe('frame planning', () => {
  it('finds the changed rectangle and merges identical frames', () => {
    expect(diffRect(bar(0).pixels, bar(0).pixels, 20, 10)).toBeNull();
    expect(diffRect(bar(0).pixels, bar(1).pixels, 20, 10)).toEqual({ x: 2, y: 0, width: 7, height: 10 });
    const plan = planFrames([bar(0), bar(1), bar(1), bar(2)], 2);
    expect(plan.map((f) => [f.index, f.span, f.x, f.width])).toEqual([[0, 1, 0, 20], [1, 2, 2, 7], [3, 1, 4, 8]]);
    expect(() => planFrames([bar(0), img(3, 3, () => [0, 0, 0, 0])])).toThrow(/same size/);
  });

  it('millisecond durations add up without drift', () => {
    const d = spanDurationsMs([1, 1, 1, 2, 1], 24);
    expect(d.reduce((a, b) => a + b, 0)).toBe(250);
    expect(d.slice(0, 3)).toEqual([42, 41, 42]);
  });
});

describe('APNG', () => {
  it('round trips frames exactly, with merged delays and the loop count', () => {
    const frames = [bar(0), bar(1), bar(1), bar(2)];
    const out = decodeApng(encodeApng(frames, { fps: 10, loopCount: 3 }));
    expect(out.plays).toBe(3);
    expect(out.frames.map((f) => f.delay)).toEqual([0.1, 0.2, 0.1]);
    expect(out.frames[0].pixels).toEqual(bar(0).pixels);
    expect(out.frames[1].pixels).toEqual(bar(1).pixels);
    expect(out.frames[2].pixels).toEqual(bar(2).pixels);
  });

  it('a noisy image survives every filter; one distinct frame is a plain PNG', () => {
    let s = 1;
    const noise = img(33, 17, () => [(s = (s * 75) % 65537) & 255, (s >> 3) & 255, (s >> 5) & 255, (s >> 7) & 255]);
    const out = decodeApng(encodeApng([noise, noise], { fps: 30 }));
    expect(out.plays).toBe(-1); // still PNG: no acTL
    expect(out.frames[0].pixels).toEqual(noise.pixels);
    expect(encodeApng([noise], { fps: 30 })).toEqual(encodeRgbaPng(noise));
  });

  it('rejects bad options', () => {
    expect(() => encodeApng([bar(0)], { fps: 0 })).toThrow(/fps/);
    expect(() => encodeApng([bar(0)], { fps: 10, loopCount: -1 })).toThrow(/loopCount/);
    expect(() => encodeApng([], { fps: 10 })).toThrow(/no frames/);
  });
});

describe('WebP', () => {
  const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  it('prefix-codes LZ77 values like the VP8L decoder reads them', () => {
    const decode = (code: number, extra: number) => {
      if (code < 4) return code + 1;
      const bits = (code - 2) >> 1;
      return ((2 + (code & 1)) << bits) + extra + 1;
    };
    for (const v of [1, 2, 4, 5, 6, 7, 8, 9, 100, 1000, 4096, 123456]) {
      const [code, , extra] = prefixEncode(v);
      expect(decode(code, extra)).toBe(v);
    }
  });

  it('length-limits skewed codes and assigns prefix-free canonical codes', () => {
    const counts = Array.from({ length: 40 }, (_, i) => 2 ** Math.min(i, 30));
    const lengths = codeLengths(counts, 15);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(15);
    expect(lengths.reduce((k, l) => k + (l ? 2 ** -l : 0), 0)).toBeLessThanOrEqual(1);
    const codes = canonicalCodes(lengths);
    const words = [...lengths].map((l, i) => codes[i].toString(2).padStart(l, '0'));
    for (const a of words) for (const b of words) if (a !== b) expect(b.startsWith(a)).toBe(false);
  });

  it('a still lossless WebP and an animated one have the right chunks', () => {
    const still = encodeWebp(bar(0));
    expect(ascii(still, 0)).toBe('RIFF');
    expect(new DataView(still.buffer).getUint32(4, true)).toBe(still.length - 8);
    expect(ascii(still, 8)).toBe('WEBP');
    expect(ascii(still, 12)).toBe('VP8L');
    expect(still[20]).toBe(0x2f);
    const anim = encodeAnimatedWebp([bar(0), bar(1), bar(1), bar(2)], { fps: 10, loopCount: 2 });
    expect(ascii(anim, 12)).toBe('VP8X');
    expect(anim[20] & 0x12).toBe(0x12); // alpha + animation
    expect(ascii(anim, 30)).toBe('ANIM');
    expect(new DataView(anim.buffer).getUint16(42, true)).toBe(2);
    const frames: number[][] = [];
    for (let o = 44; o < anim.length; ) {
      const len = new DataView(anim.buffer).getUint32(o + 4, true);
      expect(ascii(anim, o)).toBe('ANMF');
      const h = anim.subarray(o + 8, o + 24);
      const u24 = (i: number) => h[i] | (h[i + 1] << 8) | (h[i + 2] << 16);
      frames.push([u24(0) * 2, u24(6) + 1, u24(12), h[15]]);
      expect(ascii(anim, o + 24)).toBe('VP8L');
      o += 8 + len + (len & 1);
    }
    expect(frames).toEqual([[0, 20, 100, 2], [2, 7, 200, 2], [4, 8, 100, 2]]);
  });
});
