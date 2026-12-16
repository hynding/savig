// Photoshop document reader (roadmap 19, spec 2026-12-16-psd-import-design). Clean-room, written
// from Adobe's published file-format description: header, colour-mode data, image resources, the
// layer and mask section (records, channel data, additional layer info) and the merged image.
// Pure and DOM-free: the editor, the headless core and the MCP server share it.
import { unzlibSync } from 'fflate';
import { PsdImportError } from '../../errors';

/** Largest file accepted. */
export const MAX_PSD_BYTES = 512 * 1024 * 1024;
/** Photoshop's own limits: 30,000 px (PSD) and 300,000 px (PSB) a side. */
const MAX_SIDE = 300000;
/** Most pixels one layer (or the canvas) may decode to. */
const MAX_PIXELS = 120_000_000;
const MAX_LAYERS = 5000;

export type PsdColorMode = 'bitmap' | 'grayscale' | 'indexed' | 'rgb' | 'cmyk' | 'multichannel' | 'duotone' | 'lab';
const COLOR_MODES: Record<number, PsdColorMode> = { 0: 'bitmap', 1: 'grayscale', 2: 'indexed', 3: 'rgb', 4: 'cmyk', 7: 'multichannel', 8: 'duotone', 9: 'lab' };

export interface PsdRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export interface PsdMask {
  rect: PsdRect;
  /** Value outside the rect (0 or 255). */
  defaultColor: number;
  disabled: boolean;
  /** width * height bytes, 0 hides and 255 shows. */
  pixels: Uint8Array;
}

/** What a record is in the layer tree (from 'lsct' / 'lsdk'). */
export type PsdSection = 'layer' | 'group-open' | 'group-closed' | 'group-end';

export interface PsdLayerRecord {
  name: string;
  rect: PsdRect;
  /** 0..255 */
  opacity: number;
  /** 'iOpa' fill opacity, 0..255 (255 when absent). */
  fillOpacity: number;
  /** Four-character blend key, e.g. 'norm', 'mul ', 'pass'. */
  blendKey: string;
  /** Clipped to the layer below. */
  clipping: boolean;
  hidden: boolean;
  section: PsdSection;
  /** Group blend key from the section divider (often 'pass'). */
  sectionBlendKey?: string;
  /** Straight RGBA of `rect`, or null when the layer has no pixels. */
  rgba: Uint8Array | null;
  mask?: PsdMask;
  /** Additional-layer-info keys seen, e.g. 'TySh', 'lfx2', 'vmsk', 'SoCo'. */
  keys: string[];
}

export interface PsdDocument {
  version: 1 | 2;
  width: number;
  height: number;
  depth: number;
  colorMode: PsdColorMode;
  /** Bottom first, as stored. */
  layers: PsdLayerRecord[];
  /** The merged image, straight RGBA, when the file carries one. */
  composite: Uint8Array | null;
  warnings: string[];
}

class Reader {
  pos = 0;
  readonly view: DataView;
  constructor(readonly b: Uint8Array) {
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  need(n: number) {
    if (n < 0 || this.pos + n > this.b.length) throw new PsdImportError('The Photoshop file is truncated or damaged.');
  }
  u8() {
    this.need(1);
    return this.b[this.pos++];
  }
  u16() {
    this.need(2);
    const v = this.view.getUint16(this.pos);
    this.pos += 2;
    return v;
  }
  i16() {
    this.need(2);
    const v = this.view.getInt16(this.pos);
    this.pos += 2;
    return v;
  }
  u32() {
    this.need(4);
    const v = this.view.getUint32(this.pos);
    this.pos += 4;
    return v;
  }
  i32() {
    this.need(4);
    const v = this.view.getInt32(this.pos);
    this.pos += 4;
    return v;
  }
  u64() {
    const hi = this.u32();
    const lo = this.u32();
    const v = hi * 2 ** 32 + lo;
    if (!Number.isSafeInteger(v)) throw new PsdImportError('The Photoshop file is truncated or damaged.');
    return v;
  }
  ascii(n: number) {
    this.need(n);
    const s = String.fromCharCode(...this.b.subarray(this.pos, this.pos + n));
    this.pos += n;
    return s;
  }
  bytes(n: number) {
    this.need(n);
    const out = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  skip(n: number) {
    this.need(n);
    this.pos += n;
  }
}

/** True when the bytes start like a Photoshop document. */
export function isPsd(bytes: Uint8Array): boolean {
  return bytes.length >= 26 && bytes[0] === 0x38 && bytes[1] === 0x42 && bytes[2] === 0x50 && bytes[3] === 0x53;
}

const rectSize = (r: PsdRect) => ({ w: Math.max(0, r.right - r.left), h: Math.max(0, r.bottom - r.top) });

/** PackBits rows, each `rowBytes` long once unpacked. */
function unpackBits(src: Uint8Array, out: Uint8Array, outPos: number, rowBytes: number): void {
  let i = 0;
  let o = outPos;
  const end = outPos + rowBytes;
  while (i < src.length && o < end) {
    const n = (src[i++] << 24) >> 24;
    if (n >= 0) {
      const count = Math.min(n + 1, end - o, src.length - i);
      out.set(src.subarray(i, i + count), o);
      i += n + 1;
      o += count;
    } else if (n !== -128) {
      const count = Math.min(1 - n, end - o);
      if (i < src.length) out.fill(src[i], o, o + count);
      i += 1;
      o += count;
    }
  }
}

/** Undo the per-row delta of ZIP-with-prediction. */
function unpredict(data: Uint8Array, w: number, h: number, depth: number): void {
  if (depth === 8) {
    for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) data[y * w + x] = (data[y * w + x] + data[y * w + x - 1]) & 0xff;
  } else if (depth === 16) {
    for (let y = 0; y < h; y++) {
      let prev = (data[y * w * 2] << 8) | data[y * w * 2 + 1];
      for (let x = 1; x < w; x++) {
        const i = (y * w + x) * 2;
        prev = (prev + ((data[i] << 8) | data[i + 1])) & 0xffff;
        data[i] = prev >> 8;
        data[i + 1] = prev & 0xff;
      }
    }
  }
}

/** One channel's samples, reduced to 8 bits a sample. */
function decodeChannel(r: Reader, end: number, w: number, h: number, depth: number, version: 1 | 2, compression?: number): Uint8Array {
  const bps = depth / 8;
  const rowBytes = w * bps;
  const comp = compression ?? r.u16();
  if (w === 0 || h === 0) {
    r.pos = Math.max(r.pos, Math.min(end, r.b.length));
    return new Uint8Array(0);
  }
  // Check the data can be there before allocating for it (a damaged size must not allocate GBs).
  const minBytes = comp === 0 ? rowBytes * h : comp === 1 ? h * (version === 2 ? 4 : 2) : 1;
  if (end - r.pos < minBytes || end > r.b.length) throw new PsdImportError('The Photoshop file is truncated or damaged.');
  const raw = new Uint8Array(rowBytes * h);
  if (comp === 0) {
    raw.set(r.bytes(raw.length));
  } else if (comp === 1) {
    const counts: number[] = [];
    for (let y = 0; y < h; y++) counts.push(version === 2 ? r.u32() : r.u16());
    for (let y = 0; y < h; y++) unpackBits(r.bytes(counts[y]), raw, y * rowBytes, rowBytes);
  } else if (comp === 2 || comp === 3) {
    let inflated: Uint8Array;
    try {
      inflated = unzlibSync(r.bytes(end - r.pos));
    } catch {
      throw new PsdImportError('A layer\'s compressed pixels are damaged.');
    }
    raw.set(inflated.subarray(0, raw.length));
    if (comp === 3) unpredict(raw, w, h, depth);
  } else {
    throw new PsdImportError(`Unknown pixel compression ${comp}.`);
  }
  if (bps === 1) return raw;
  const out = new Uint8Array(w * h);
  if (depth === 16) for (let i = 0; i < out.length; i++) out[i] = raw[i * 2];
  else if (depth === 32) {
    const v = new DataView(raw.buffer);
    for (let i = 0; i < out.length; i++) {
      const f = v.getFloat32(i * 4);
      out[i] = Math.round(Math.min(1, Math.max(0, Math.pow(Number.isFinite(f) ? Math.max(0, f) : 0, 1 / 2.2))) * 255);
    }
  }
  return out;
}

/** Colour channels (by id) to straight RGBA. */
function toRgba(mode: PsdColorMode, chans: Map<number, Uint8Array>, n: number): Uint8Array {
  const out = new Uint8Array(n * 4);
  const a = chans.get(-1);
  const c0 = chans.get(0);
  const c1 = chans.get(1);
  const c2 = chans.get(2);
  const c3 = chans.get(3);
  for (let i = 0; i < n; i++) {
    let r = 0;
    let g = 0;
    let b = 0;
    if (mode === 'grayscale' || mode === 'duotone') {
      r = g = b = c0 ? c0[i] : 0;
    } else if (mode === 'cmyk') {
      // Stored inverted (255 = no ink); a plain multiply is close enough for a reference image.
      const k = c3 ? c3[i] : 255;
      r = c0 ? Math.round((c0[i] * k) / 255) : 0;
      g = c1 ? Math.round((c1[i] * k) / 255) : 0;
      b = c2 ? Math.round((c2[i] * k) / 255) : 0;
    } else {
      r = c0 ? c0[i] : 0;
      g = c1 ? c1[i] : 0;
      b = c2 ? c2[i] : 0;
    }
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = a ? a[i] : 255;
  }
  return out;
}

function readRect(r: Reader): PsdRect {
  const top = r.i32();
  const left = r.i32();
  const bottom = r.i32();
  const right = r.i32();
  return { top, left, bottom, right };
}

function checkRect(rect: PsdRect): void {
  const { w, h } = rectSize(rect);
  if (Math.abs(rect.top) > MAX_SIDE * 2 || Math.abs(rect.left) > MAX_SIDE * 2 || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) {
    throw new PsdImportError('A layer is larger than Photoshop allows.');
  }
}

interface RawLayer {
  rec: PsdLayerRecord;
  channels: { id: number; length: number }[];
  maskRect?: PsdRect;
  maskDefault: number;
  maskDisabled: boolean;
}

/** Block lengths should already be even, but some writers pad after the block: step over pad
 *  bytes when the next signature starts a little further on. */
function skipPad(r: Reader, end: number): void {
  for (let pad = 0; pad < 4 && r.pos + pad + 4 <= end; pad++) {
    const sig = String.fromCharCode(...r.b.subarray(r.pos + pad, r.pos + pad + 4));
    if (sig === '8BIM' || sig === '8B64') {
      r.pos += pad;
      return;
    }
    if (r.b[r.pos + pad] !== 0) return;
  }
}

const LONG_KEYS = new Set(['LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD']);

function readLayerInfo(r: Reader, end: number, doc: PsdDocument, depth: number): void {
  if (r.pos >= end) return;
  let count = r.i16();
  count = Math.abs(count);
  if (count > MAX_LAYERS) throw new PsdImportError(`The document has more than ${MAX_LAYERS} layers.`);
  const raws: RawLayer[] = [];
  for (let li = 0; li < count; li++) {
    const rect = readRect(r);
    checkRect(rect);
    const nch = r.u16();
    if (nch > 56) throw new PsdImportError('A layer has too many channels.');
    const channels: RawLayer['channels'] = [];
    for (let c = 0; c < nch; c++) channels.push({ id: r.i16(), length: doc.version === 2 ? r.u64() : r.u32() });
    if (r.ascii(4) !== '8BIM') throw new PsdImportError('A layer record is damaged.');
    const blendKey = r.ascii(4);
    const opacity = r.u8();
    const clipping = r.u8() === 1;
    const flags = r.u8();
    r.u8(); // filler
    const extraLen = r.u32();
    const extraEnd = r.pos + extraLen;
    r.need(extraLen);
    const raw: RawLayer = {
      rec: { name: '', rect, opacity, fillOpacity: 255, blendKey, clipping, hidden: (flags & 2) !== 0, section: 'layer', rgba: null, keys: [] },
      channels,
      maskDefault: 0,
      maskDisabled: false,
    };
    // Layer mask / adjustment layer data.
    const maskLen = r.u32();
    const maskEnd = r.pos + maskLen;
    if (maskLen >= 18) {
      raw.maskRect = readRect(r);
      checkRect(raw.maskRect);
      raw.maskDefault = r.u8();
      const mflags = r.u8();
      raw.maskDisabled = (mflags & 2) !== 0;
    }
    r.pos = maskEnd;
    // Blending ranges.
    const rangesLen = r.u32();
    r.skip(rangesLen);
    // Pascal name, padded to 4.
    const nameLen = r.u8();
    raw.rec.name = new TextDecoder('latin1').decode(r.bytes(nameLen));
    r.skip((4 - ((nameLen + 1) % 4)) % 4);
    while (r.pos + 12 <= extraEnd) {
      const sig = r.ascii(4);
      if (sig !== '8BIM' && sig !== '8B64') break;
      const key = r.ascii(4);
      const len = doc.version === 2 && LONG_KEYS.has(key) ? r.u64() : r.u32();
      const dataEnd = r.pos + len;
      if (dataEnd > extraEnd) break;
      raw.rec.keys.push(key);
      if (key === 'luni' && len >= 4) {
        const n = Math.min(r.u32(), Math.floor((len - 4) / 2));
        const units: number[] = [];
        for (let i = 0; i < n; i++) units.push(r.u16());
        const name = String.fromCharCode(...units).replace(/\0+$/, '');
        if (name) raw.rec.name = name;
      } else if ((key === 'lsct' || key === 'lsdk') && len >= 4) {
        const type = r.u32();
        raw.rec.section = type === 1 ? 'group-open' : type === 2 ? 'group-closed' : type === 3 ? 'group-end' : 'layer';
        if (len >= 12 && r.ascii(4) === '8BIM') raw.rec.sectionBlendKey = r.ascii(4);
      } else if (key === 'iOpa' && len >= 1) {
        raw.rec.fillOpacity = r.u8();
      }
      r.pos = dataEnd;
      skipPad(r, extraEnd);
    }
    r.pos = extraEnd;
    raws.push(raw);
  }
  // Channel image data, layer by layer.
  for (const raw of raws) {
    const { w, h } = rectSize(raw.rec.rect);
    const chans = new Map<number, Uint8Array>();
    for (const ch of raw.channels) {
      const end = r.pos + ch.length;
      r.need(ch.length);
      if (ch.length < 2) {
        r.pos = end;
        continue;
      }
      const isMask = ch.id === -2;
      if (ch.id === -3 || ch.id < -3 || ch.id > 3) {
        r.pos = end;
        continue;
      }
      const mr = isMask ? raw.maskRect : raw.rec.rect;
      if (!mr) {
        r.pos = end;
        continue;
      }
      const sz = rectSize(mr);
      chans.set(ch.id, decodeChannel(r, end, sz.w, sz.h, depth, doc.version));
      r.pos = end;
    }
    if (w > 0 && h > 0 && [0, 1, 2, 3, -1].some((id) => chans.has(id))) raw.rec.rgba = toRgba(doc.colorMode, chans, w * h);
    const m = chans.get(-2);
    if (m && raw.maskRect && m.length) raw.rec.mask = { rect: raw.maskRect, defaultColor: raw.maskDefault, disabled: raw.maskDisabled, pixels: m };
    doc.layers.push(raw.rec);
  }
}

/** Parse a .psd / .psb into its layer records and merged image. Throws `PsdImportError`. */
export function readPsd(bytes: Uint8Array): PsdDocument {
  if (bytes.length > MAX_PSD_BYTES) throw new PsdImportError('The Photoshop file is too large to import.');
  if (!isPsd(bytes)) throw new PsdImportError('The file is not a Photoshop document.');
  const r = new Reader(bytes);
  r.skip(4);
  const version = r.u16();
  if (version !== 1 && version !== 2) throw new PsdImportError(`Unknown Photoshop file version ${version}.`);
  r.skip(6);
  const nChannels = r.u16();
  const height = r.u32();
  const width = r.u32();
  const depth = r.u16();
  const mode = COLOR_MODES[r.u16()];
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) throw new PsdImportError('The canvas size is not supported.');
  if (depth !== 8 && depth !== 16 && depth !== 32) throw new PsdImportError(depth === 1 ? 'Bitmap (1-bit) documents are not supported; convert to RGB in Photoshop first.' : `Bit depth ${depth} is not supported.`);
  if (mode !== 'rgb' && mode !== 'grayscale' && mode !== 'cmyk' && mode !== 'duotone') {
    throw new PsdImportError(`${mode ? mode[0].toUpperCase() + mode.slice(1) : 'This'} colour mode is not supported; convert to RGB in Photoshop first.`);
  }
  const doc: PsdDocument = { version: version as 1 | 2, width, height, depth, colorMode: mode, layers: [], composite: null, warnings: [] };
  if (mode === 'cmyk') doc.warnings.push('CMYK colours were converted to RGB approximately.');
  if (mode === 'duotone') doc.warnings.push('The duotone document was imported in grayscale.');
  if (depth === 32) doc.warnings.push('32-bit colours were tone-mapped to 8 bits.');

  r.skip(r.u32()); // colour mode data
  r.skip(r.u32()); // image resources
  const lmLen = version === 2 ? r.u64() : r.u32();
  const lmEnd = r.pos + lmLen;
  r.need(lmLen);
  if (lmLen > 0) {
    const liLen = version === 2 ? r.u64() : r.u32();
    const liEnd = r.pos + liLen;
    r.need(liLen);
    if (liLen > 0) readLayerInfo(r, liEnd, doc, depth);
    r.pos = liEnd;
    // Global layer mask info.
    if (r.pos + 4 <= lmEnd) r.skip(r.u32());
    // Document-level additional info: 16 / 32-bit documents keep their layers in Lr16 / Lr32.
    while (r.pos + 12 <= lmEnd) {
      const sig = r.ascii(4);
      if (sig !== '8BIM' && sig !== '8B64') break;
      const key = r.ascii(4);
      const len = version === 2 && LONG_KEYS.has(key) ? r.u64() : r.u32();
      const end = r.pos + len;
      if (end > lmEnd) break;
      if ((key === 'Lr16' || key === 'Lr32' || key === 'Layr') && doc.layers.length === 0) readLayerInfo(r, end, doc, depth);
      r.pos = end;
      skipPad(r, lmEnd);
    }
  }
  r.pos = lmEnd;
  // Merged image: all channels share one compression.
  if (r.pos + 2 <= bytes.length) {
    try {
      const comp = r.u16();
      const n = width * height;
      const chans = new Map<number, Uint8Array>();
      const colorCount = mode === 'grayscale' || mode === 'duotone' ? 1 : mode === 'cmyk' ? 4 : 3;
      const ids = [...Array(Math.min(nChannels, colorCount)).keys()];
      if (nChannels > colorCount) ids.push(-1);
      if (comp === 1 && depth !== 32) {
        const counts: number[] = [];
        for (let i = 0; i < ids.length * height; i++) counts.push(version === 2 ? r.u32() : r.u16());
        const bps = depth / 8;
        ids.forEach((id, ci) => {
          const raw = new Uint8Array(width * bps * height);
          for (let y = 0; y < height; y++) unpackBits(r.bytes(counts[ci * height + y]), raw, y * width * bps, width * bps);
          chans.set(id, bps === 1 ? raw : raw.filter((_v, i) => i % bps === 0));
        });
      } else if (comp === 0) {
        for (const id of ids) chans.set(id, decodeChannel(r, r.pos + width * height * (depth / 8), width, height, depth, doc.version, 0));
      }
      if (chans.size) {
        // The merged image's extra channel is an alpha only in a layered document; keep it opaque otherwise.
        if (doc.layers.length === 0) chans.delete(-1);
        doc.composite = toRgba(mode, chans, n);
      }
    } catch (err) {
      if (!(err instanceof PsdImportError)) throw err;
      doc.warnings.push('The merged image could not be read.');
    }
  }
  return doc;
}
