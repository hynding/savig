// Lossless WebP encoder (roadmap 17, spec 2026-12-15-apng-webp-export): a small pure-TS VP8L
// encoder (subtract-green transform, LZ77 runs against the previous pixel and the row above,
// canonical prefix codes) plus the animated WebP container (VP8X + ANIM + ANMF). No color cache
// and no predictor transform, so files are larger than libwebp's, but exact and dependency-free.
import { checkAnimOptions, FramePlanner, spanDurationsMs, type AnimEncodeOptions, type PlannedFrame, type RgbaImage } from './animFrames';
import { concat, type AnimatedImageEncoder } from './apng';

const MAX_DIM = 16384;
const NUM_LENGTH_CODES = 24;
const GREEN_ALPHABET = 256 + NUM_LENGTH_CODES;
const DIST_ALPHABET = 40;
const MAX_LENGTH = 4096;
const MIN_MATCH = 3;
const CODE_LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

class BitWriter {
  private buf = new Uint8Array(1 << 16);
  private pos = 0;
  private acc = 0;
  private n = 0;
  write(value: number, bits: number): void {
    // bits <= 24 per call keeps acc within 32 bits
    while (bits > 16) {
      this.write(value & 0xffff, 16);
      value >>>= 16;
      bits -= 16;
    }
    this.acc |= (value & ((1 << bits) - 1)) << this.n;
    this.n += bits;
    while (this.n >= 8) {
      this.byte(this.acc & 0xff);
      this.acc >>>= 8;
      this.n -= 8;
    }
  }
  /** A prefix code, most significant code bit first (codes are read bit by bit). */
  writeCode(code: number, len: number): void {
    let rev = 0;
    for (let i = 0; i < len; i++) rev |= ((code >> i) & 1) << (len - 1 - i);
    this.write(rev, len);
  }
  private byte(b: number): void {
    if (this.pos === this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.buf[this.pos++] = b;
  }
  finish(): Uint8Array {
    if (this.n > 0) this.byte(this.acc & 0xff);
    this.acc = 0;
    this.n = 0;
    return this.buf.slice(0, this.pos);
  }
}

/** Huffman code lengths for `counts`, no longer than `limit` bits. Unused symbols get 0. */
export function codeLengths(counts: ArrayLike<number>, limit: number): Uint8Array {
  const n = counts.length;
  const lengths = new Uint8Array(n);
  const used: number[] = [];
  for (let i = 0; i < n; i++) if (counts[i] > 0) used.push(i);
  if (used.length === 0) return lengths;
  if (used.length === 1) {
    lengths[used[0]] = 1;
    return lengths;
  }
  let weights = used.map((i) => counts[i]);
  for (;;) {
    // Build a Huffman tree with a simple sorted merge (alphabets here are at most 280 symbols).
    type Node = { w: number; sym: number; l?: Node; r?: Node };
    let nodes: Node[] = weights.map((w, k) => ({ w, sym: used[k] }));
    nodes.sort((a, b) => a.w - b.w || a.sym - b.sym);
    while (nodes.length > 1) {
      const a = nodes.shift()!;
      const b = nodes.shift()!;
      const m: Node = { w: a.w + b.w, sym: -1, l: a, r: b };
      let i = 0;
      while (i < nodes.length && nodes[i].w <= m.w) i++;
      nodes.splice(i, 0, m);
    }
    let max = 0;
    const walk = (nd: Node, d: number) => {
      if (nd.sym >= 0) {
        lengths[nd.sym] = d;
        if (d > max) max = d;
        return;
      }
      walk(nd.l!, d + 1);
      walk(nd.r!, d + 1);
    };
    walk(nodes[0], 0);
    if (max <= limit) return lengths;
    // Too deep: flatten the distribution and try again.
    weights = weights.map((w) => Math.max(1, w >>> 1));
    nodes = [];
  }
}

/** Canonical codes for code lengths (shorter first, then by symbol). */
export function canonicalCodes(lengths: Uint8Array): Uint32Array {
  const max = lengths.reduce((m, l) => Math.max(m, l), 0);
  const blCount = new Uint32Array(max + 1);
  for (const l of lengths) if (l) blCount[l]++;
  const next = new Uint32Array(max + 2);
  let code = 0;
  for (let bits = 1; bits <= max; bits++) {
    code = (code + blCount[bits - 1]) << 1;
    next[bits] = code;
  }
  const codes = new Uint32Array(lengths.length);
  for (let s = 0; s < lengths.length; s++) if (lengths[s]) codes[s] = next[lengths[s]]++;
  return codes;
}

interface PrefixCode {
  lengths: Uint8Array;
  codes: Uint32Array;
}

/** Write one prefix code's definition and return the code to write symbols with. */
function writePrefixCode(w: BitWriter, counts: Uint32Array): PrefixCode {
  const used: number[] = [];
  for (let i = 0; i < counts.length; i++) if (counts[i] > 0) used.push(i);
  // Simple code: one or two symbols below 256.
  if (used.length <= 2 && used.every((s) => s < 256)) {
    const syms = used.length ? used : [0];
    w.write(1, 1); // simple
    w.write(syms.length - 1, 1);
    const first8 = syms[0] > 1 ? 1 : 0;
    w.write(first8, 1);
    w.write(syms[0], first8 ? 8 : 1);
    if (syms.length === 2) w.write(syms[1], 8);
    const lengths = new Uint8Array(counts.length);
    const codes = new Uint32Array(counts.length);
    if (syms.length === 2) {
      lengths[syms[0]] = 1;
      lengths[syms[1]] = 1;
      codes[syms[0]] = 0;
      codes[syms[1]] = 1;
    } // one symbol: zero bits
    return { lengths, codes };
  }
  // A normal code needs two or more symbols.
  const c = Uint32Array.from(counts);
  if (used.length === 1) c[used[0] === 0 ? 1 : 0] = 1;
  const lengths = codeLengths(c, 15);
  // Code lengths, run-length coded with 16 (repeat previous), 17 / 18 (zeros).
  const tokens: Array<[number, number, number]> = []; // [symbol, extraValue, extraBits]
  let prev = 8;
  for (let i = 0; i < lengths.length; ) {
    const l = lengths[i];
    let run = 1;
    while (i + run < lengths.length && lengths[i + run] === l) run++;
    if (l === 0) {
      let left = run;
      while (left > 0) {
        if (left >= 11) {
          const k = Math.min(138, left);
          tokens.push([18, k - 11, 7]);
          left -= k;
        } else if (left >= 3) {
          tokens.push([17, left - 3, 3]);
          left = 0;
        } else {
          for (; left > 0; left--) tokens.push([0, 0, 0]);
        }
      }
    } else {
      let left = run;
      if (l !== prev) {
        tokens.push([l, 0, 0]);
        left--;
        prev = l;
      }
      while (left > 0) {
        if (left >= 3) {
          const k = Math.min(6, left);
          tokens.push([16, k - 3, 2]);
          left -= k;
        } else {
          tokens.push([l, 0, 0]);
          left--;
        }
      }
    }
    i += run;
  }
  const clCounts = new Uint32Array(19);
  for (const t of tokens) clCounts[t[0]]++;
  let clUsed = 0;
  for (const n of clCounts) if (n) clUsed++;
  if (clUsed === 1) clCounts[clCounts[0] ? 1 : 0] = 1;
  const clLengths = codeLengths(clCounts, 7);
  const clCodes = canonicalCodes(clLengths);
  let numCl = 19;
  while (numCl > 4 && clLengths[CODE_LENGTH_ORDER[numCl - 1]] === 0) numCl--;
  w.write(0, 1); // normal
  w.write(numCl - 4, 4);
  for (let i = 0; i < numCl; i++) w.write(clLengths[CODE_LENGTH_ORDER[i]], 3);
  w.write(0, 1); // max_symbol = alphabet size
  for (const [sym, extra, bits] of tokens) {
    w.writeCode(clCodes[sym], clLengths[sym]);
    if (bits) w.write(extra, bits);
  }
  return { lengths, codes: canonicalCodes(lengths) };
}

/** LZ77 prefix coding of a length or distance value (>= 1): [prefix symbol, extra bits, extra value]. */
export function prefixEncode(value: number): [number, number, number] {
  const d = value - 1;
  if (d < 4) return [d, 0, 0];
  const hb = 31 - Math.clz32(d);
  const second = (d >> (hb - 1)) & 1;
  const extraBits = hb - 1;
  return [2 * hb + second, extraBits, d & ((1 << extraBits) - 1)];
}

/** One VP8L bitstream (without the RIFF / chunk header) for an RGBA image. */
export function encodeVp8l(img: RgbaImage): Uint8Array {
  const { width, height, pixels } = img;
  if (width < 1 || height < 1 || width > MAX_DIM || height > MAX_DIM) throw new Error(`WebP frames must be 1..${MAX_DIM} px on each side`);
  const n = width * height;
  // ARGB after the subtract-green transform.
  const argb = new Uint32Array(n);
  let hasAlpha = false;
  for (let i = 0; i < n; i++) {
    const r = pixels[i * 4];
    const g = pixels[i * 4 + 1];
    const b = pixels[i * 4 + 2];
    const a = pixels[i * 4 + 3];
    if (a !== 255) hasAlpha = true;
    argb[i] = ((a << 24) | (((r - g) & 0xff) << 16) | (g << 8) | ((b - g) & 0xff)) >>> 0;
  }
  // Tokens: a literal pixel index, or a copy (length, distance code 1 = row above, 2 = left).
  const kind = new Uint8Array(n); // 0 none (inside a copy), 1 literal, 2 copy
  const copyLen = new Uint32Array(n);
  const copyDist = new Uint8Array(n);
  for (let i = 0; i < n; ) {
    let left = 0;
    if (i >= 1) while (left < MAX_LENGTH && i + left < n && argb[i + left] === argb[i + left - 1]) left++;
    let up = 0;
    if (i >= width) while (up < MAX_LENGTH && i + up < n && argb[i + up] === argb[i + up - width]) up++;
    const best = Math.max(left, up);
    if (best >= MIN_MATCH) {
      kind[i] = 2;
      copyLen[i] = best;
      copyDist[i] = up >= left ? 1 : 2;
      i += best;
    } else {
      kind[i] = 1;
      i++;
    }
  }
  const green = new Uint32Array(GREEN_ALPHABET);
  const red = new Uint32Array(256);
  const blue = new Uint32Array(256);
  const alpha = new Uint32Array(256);
  const dist = new Uint32Array(DIST_ALPHABET);
  for (let i = 0; i < n; i++) {
    if (kind[i] === 1) {
      const p = argb[i];
      green[(p >>> 8) & 0xff]++;
      red[(p >>> 16) & 0xff]++;
      blue[p & 0xff]++;
      alpha[p >>> 24]++;
    } else if (kind[i] === 2) {
      green[256 + prefixEncode(copyLen[i])[0]]++;
      dist[prefixEncode(copyDist[i])[0]]++;
    }
  }
  const w = new BitWriter();
  w.write(0x2f, 8);
  w.write(width - 1, 14);
  w.write(height - 1, 14);
  w.write(hasAlpha ? 1 : 0, 1);
  w.write(0, 3); // version
  w.write(1, 1); // a transform follows
  w.write(2, 2); // SUBTRACT_GREEN
  w.write(0, 1); // no more transforms
  w.write(0, 1); // no color cache
  w.write(0, 1); // no meta prefix codes
  const cg = writePrefixCode(w, green);
  const cr = writePrefixCode(w, red);
  const cb = writePrefixCode(w, blue);
  const ca = writePrefixCode(w, alpha);
  const cd = writePrefixCode(w, dist);
  for (let i = 0; i < n; i++) {
    if (kind[i] === 1) {
      const p = argb[i];
      const gs = (p >>> 8) & 0xff;
      const rs = (p >>> 16) & 0xff;
      const bs = p & 0xff;
      const as = p >>> 24;
      w.writeCode(cg.codes[gs], cg.lengths[gs]);
      w.writeCode(cr.codes[rs], cr.lengths[rs]);
      w.writeCode(cb.codes[bs], cb.lengths[bs]);
      w.writeCode(ca.codes[as], ca.lengths[as]);
    } else if (kind[i] === 2) {
      const [ls, lb, lv] = prefixEncode(copyLen[i]);
      w.writeCode(cg.codes[256 + ls], cg.lengths[256 + ls]);
      if (lb) w.write(lv, lb);
      const [ds, db, dv] = prefixEncode(copyDist[i]);
      w.writeCode(cd.codes[ds], cd.lengths[ds]);
      if (db) w.write(dv, db);
    }
  }
  return w.finish();
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function riffChunk(fourcc: string, data: Uint8Array): Uint8Array {
  const pad = data.length & 1;
  const out = new Uint8Array(8 + data.length + pad);
  out.set(ascii(fourcc), 0);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

const u24 = (out: Uint8Array, at: number, v: number) => {
  out[at] = v & 0xff;
  out[at + 1] = (v >> 8) & 0xff;
  out[at + 2] = (v >> 16) & 0xff;
};

function riff(chunks: Uint8Array[]): Uint8Array {
  const body = concat([ascii('WEBP'), ...chunks]);
  const head = new Uint8Array(8);
  head.set(ascii('RIFF'), 0);
  new DataView(head.buffer).setUint32(4, body.length, true);
  return concat([head, body]);
}

/** A still lossless WebP. */
export function encodeWebp(img: RgbaImage): Uint8Array {
  return riff([riffChunk('VP8L', encodeVp8l(img))]);
}

/** Streaming lossless animated WebP encoder: holds only the previous frame and encoded data. */
export function createWebpEncoder(opts: AnimEncodeOptions): AnimatedImageEncoder {
  const { fps, loopCount } = checkAnimOptions(opts);
  const planner = new FramePlanner(2);
  const stored: Array<{ frame: PlannedFrame; data: Uint8Array }> = [];
  let width = 0;
  let height = 0;
  let count = 0;
  return {
    add(img) {
      if (!count) {
        if (img.width > MAX_DIM || img.height > MAX_DIM) throw new Error(`WebP frames must be 1..${MAX_DIM} px on each side`);
        width = img.width;
        height = img.height;
      }
      const r = planner.add(img, count++);
      if (!r.merged) stored.push({ frame: r.frame, data: encodeVp8l({ width: r.frame.width, height: r.frame.height, pixels: r.pixels }) });
    },
    finish() {
      if (!stored.length) throw new Error('no frames to encode');
      if (stored.length === 1) return riff([riffChunk('VP8L', stored[0].data)]);
      const vp8x = new Uint8Array(10);
      vp8x[0] = 0x10 | 0x02; // alpha + animation
      u24(vp8x, 4, width - 1);
      u24(vp8x, 7, height - 1);
      const anim = new Uint8Array(6); // background 0,0,0,0 (transparent)
      new DataView(anim.buffer).setUint16(4, loopCount, true);
      const durations = spanDurationsMs(stored.map((s) => s.frame.span), fps);
      const chunks = [riffChunk('VP8X', vp8x), riffChunk('ANIM', anim)];
      stored.forEach(({ frame: f, data }, k) => {
        const head = new Uint8Array(16);
        u24(head, 0, f.x / 2);
        u24(head, 3, f.y / 2);
        u24(head, 6, f.width - 1);
        u24(head, 9, f.height - 1);
        u24(head, 12, Math.min(0xffffff, durations[k]));
        head[15] = 0x02; // do not blend, dispose none
        chunks.push(riffChunk('ANMF', concat([head, riffChunk('VP8L', data)])));
      });
      return riff(chunks);
    },
  };
}

/** Encode frames rendered at `fps` as a lossless animated WebP. One distinct frame gives a still WebP. */
export function encodeAnimatedWebp(frames: readonly RgbaImage[], opts: AnimEncodeOptions): Uint8Array {
  const enc = createWebpEncoder(opts);
  for (const f of frames) enc.add(f);
  return enc.finish();
}
