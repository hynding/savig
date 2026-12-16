// Bitmaps in an Animate document (roadmap 18 .fla import, 17/18). A DOMBitmapItem names the
// original picture under LIBRARY/ (`href`) and Animate's own cached copy under bin/
// (`bitmapDataHRef`). The original is used when the file has it. Otherwise the cache is read: a
// JPEG is stored as is; a lossless picture is a small header followed by zlib-compressed rows of
// premultiplied ARGB, which is decoded and re-encoded as PNG. Anything else is reported.
import { unzlibSync } from 'fflate';
import type { ImageAsset } from '@savig/engine';
import { bytesToBase64 } from '../../bytes';
import { encodeRgbaPng } from '../../export/apng';
import { num, type XmlNode } from './xml';

/** Largest picture side decoded from the cache, in pixels. */
const MAX_SIDE = 8192;

export interface BitmapSource {
  bytes: Uint8Array;
  mime: ImageAsset['mimeType'];
  width: number;
  height: number;
}

function sniff(bytes: Uint8Array): ImageAsset['mimeType'] | undefined {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  return undefined;
}

/** Natural size from the file header (PNG IHDR, GIF screen, JPEG SOFn). */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const mime = sniff(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === 'image/png' && bytes.length >= 24) return { width: dv.getUint32(16), height: dv.getUint32(20) };
  if (mime === 'image/gif' && bytes.length >= 10) return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return undefined;
      const marker = bytes[i + 1];
      const len = dv.getUint16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: dv.getUint16(i + 7), height: dv.getUint16(i + 5) };
      }
      i += 2 + len;
    }
  }
  return undefined;
}

/** Decode Animate's lossless bitmap cache: 0x0503 (LE), row bytes, width, height (u16 LE), the
 *  frame rect (4 × u32), a has-alpha flag, a compressed flag, then either 2-byte-length-prefixed
 *  zlib chunks ending in a zero length, or raw rows. Pixels are premultiplied A, R, G, B. */
export function decodeLosslessDat(dat: Uint8Array): { width: number; height: number; pixels: Uint8Array } | undefined {
  if (dat.length < 28 || dat[0] !== 0x03 || dat[1] !== 0x05) return undefined;
  const dv = new DataView(dat.buffer, dat.byteOffset, dat.byteLength);
  const rowBytes = dv.getUint16(2, true);
  const width = dv.getUint16(4, true);
  const height = dv.getUint16(6, true);
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || rowBytes < width * 4) return undefined;
  const hasAlpha = dat[24] !== 0;
  const compressed = dat[25] !== 0;
  let raw: Uint8Array;
  if (compressed) {
    const parts: Uint8Array[] = [];
    let i = 26;
    let total = 0;
    while (i + 2 <= dat.length) {
      const len = dv.getUint16(i, true);
      i += 2;
      if (len === 0) break;
      parts.push(dat.subarray(i, i + len));
      total += len;
      i += len;
    }
    const z = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      z.set(p, o);
      o += p.length;
    }
    try {
      raw = unzlibSync(z);
    } catch {
      return undefined;
    }
  } else {
    raw = dat.subarray(26 + 8);
  }
  if (raw.length < rowBytes * height) return undefined;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = y * rowBytes + x * 4;
      const d = (y * width + x) * 4;
      const a = hasAlpha ? raw[s] : 255;
      // Undo the premultiplication (a fully transparent pixel stays black).
      const un = (c: number) => (a === 0 ? 0 : a === 255 ? c : Math.min(255, Math.round((c * 255) / a)));
      pixels[d] = un(raw[s + 1]);
      pixels[d + 1] = un(raw[s + 2]);
      pixels[d + 2] = un(raw[s + 3]);
      pixels[d + 3] = a;
    }
  }
  return { width, height, pixels };
}

/** The picture behind a DOMBitmapItem, or undefined (with why) when the file lacks it. */
export function readBitmapItem(item: XmlNode, root: string, files: Map<string, Uint8Array>): BitmapSource | string {
  const href = item.attrs.href;
  const original = href ? files.get(`${root}LIBRARY/${href}`) : undefined;
  if (original) {
    const mime = sniff(original);
    const size = imageSize(original);
    if (mime && size) return { bytes: original, mime, ...size };
  }
  const datName = item.attrs.bitmapDataHRef;
  const dat = datName ? files.get(`${root}bin/${datName}`) : undefined;
  if (dat) {
    const mime = sniff(dat);
    const size = mime ? imageSize(dat) : undefined;
    if (mime && size) return { bytes: dat, mime, ...size };
    const decoded = decodeLosslessDat(dat);
    if (decoded) return { bytes: encodeRgbaPng(decoded), mime: 'image/png', width: decoded.width, height: decoded.height };
    return 'A bitmap stored in a form Savig cannot read was left out.';
  }
  return 'A bitmap missing from the file was left out.';
}

/** The image asset for a bitmap source. Smoothing off when Animate had it off. */
export function bitmapAsset(id: string, name: string, src: BitmapSource, item: XmlNode): ImageAsset {
  const asset: ImageAsset = {
    id,
    kind: 'image',
    name,
    mimeType: src.mime,
    dataUrl: `data:${src.mime};base64,${bytesToBase64(src.bytes)}`,
    width: src.width || Math.round(num(item, 'frameRight', 0) / 20),
    height: src.height || Math.round(num(item, 'frameBottom', 0) / 20),
  };
  if (item.attrs.allowSmoothing === 'false') asset.smoothing = false;
  return asset;
}
