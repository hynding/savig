// Test helper: a small Photoshop writer for the reader's tests (roadmap 19). Writes 8-bit RGB
// documents with layer records, groups, masks and the compressions the reader handles.
import { zlibSync } from 'fflate';

export interface FixtureLayer {
  name: string;
  rect?: { top: number; left: number; bottom: number; right: number };
  /** Straight RGBA of rect. */
  rgba?: Uint8Array;
  opacity?: number;
  fillOpacity?: number;
  hidden?: boolean;
  blend?: string;
  clipping?: boolean;
  /** 1 open group, 2 closed group, 3 group end marker. */
  section?: 1 | 2 | 3;
  sectionBlend?: string;
  mask?: { rect: { top: number; left: number; bottom: number; right: number }; pixels: Uint8Array; defaultColor?: number; disabled?: boolean };
  /** Extra empty additional-info blocks, e.g. 'TySh', 'lfx2'. */
  keys?: string[];
  unicodeName?: string;
}

export interface FixtureDoc {
  width: number;
  height: number;
  /** Bottom first. */
  layers: FixtureLayer[];
  composite?: Uint8Array;
  compression?: 0 | 1 | 2 | 3;
  version?: 1 | 2;
}

class W {
  parts: number[] = [];
  u8(v: number) { this.parts.push(v & 0xff); }
  u16(v: number) { this.u8(v >> 8); this.u8(v); }
  u32(v: number) { this.u16(v >>> 16); this.u16(v & 0xffff); }
  u64(v: number) { this.u32(Math.floor(v / 2 ** 32)); this.u32(v >>> 0); }
  i32(v: number) { this.u32(v >>> 0); }
  ascii(s: string) { for (const c of s) this.u8(c.charCodeAt(0)); }
  bytes(b: Uint8Array | number[]) { for (const v of b) this.u8(v); }
  get length() { return this.parts.length; }
  out() { return new Uint8Array(this.parts); }
}

function packBits(row: Uint8Array): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < row.length) {
    let run = 1;
    while (i + run < row.length && run < 128 && row[i + run] === row[i]) run++;
    if (run > 1) {
      out.push((1 - run) & 0xff, row[i]);
      i += run;
    } else {
      let lit = 1;
      while (i + lit < row.length && lit < 128 && !(i + lit + 1 < row.length && row[i + lit] === row[i + lit + 1])) lit++;
      out.push(lit - 1, ...row.subarray(i, i + lit));
      i += lit;
    }
  }
  return out;
}

function channelData(samples: Uint8Array, w: number, h: number, comp: number, version: 1 | 2): Uint8Array {
  const wr = new W();
  wr.u16(comp);
  if (comp === 0) wr.bytes(samples);
  else if (comp === 1) {
    const rows = Array.from({ length: h }, (_v, y) => packBits(samples.subarray(y * w, (y + 1) * w)));
    for (const r of rows) {
      if (version === 2) wr.u32(r.length);
      else wr.u16(r.length);
    }
    for (const r of rows) wr.bytes(r);
  } else {
    const data = new Uint8Array(samples);
    if (comp === 3) for (let y = 0; y < h; y++) for (let x = w - 1; x > 0; x--) data[y * w + x] = (data[y * w + x] - data[y * w + x - 1]) & 0xff;
    wr.bytes(zlibSync(data));
  }
  return wr.out();
}

export function writePsd(doc: FixtureDoc): Uint8Array {
  const version = doc.version ?? 1;
  const comp = doc.compression ?? 1;
  const w = new W();
  w.ascii('8BPS');
  w.u16(version);
  w.bytes([0, 0, 0, 0, 0, 0]);
  w.u16(4);
  w.u32(doc.height);
  w.u32(doc.width);
  w.u16(8);
  w.u16(3);
  w.u32(0); // colour mode data
  w.u32(0); // resources

  const records = new W();
  const images = new W();
  records.u16(doc.layers.length);
  for (const l of doc.layers) {
    const rect = l.rect ?? { top: 0, left: 0, bottom: 0, right: 0 };
    const lw = rect.right - rect.left;
    const lh = rect.bottom - rect.top;
    const chans: [number, Uint8Array][] = [];
    if (l.rgba) for (const [id, off] of [[-1, 3], [0, 0], [1, 1], [2, 2]] as const) chans.push([id, channelData(l.rgba.filter((_v, i) => i % 4 === off), lw, lh, comp, version)]);
    else for (const id of [-1, 0, 1, 2]) chans.push([id, channelData(new Uint8Array(0), 0, 0, 0, version)]);
    if (l.mask) {
      const mw = l.mask.rect.right - l.mask.rect.left;
      const mh = l.mask.rect.bottom - l.mask.rect.top;
      chans.push([-2, channelData(l.mask.pixels, mw, mh, comp, version)]);
    }
    for (const v of [rect.top, rect.left, rect.bottom, rect.right]) records.i32(v);
    records.u16(chans.length);
    for (const [id, data] of chans) {
      records.u16(id & 0xffff);
      if (version === 2) records.u64(data.length);
      else records.u32(data.length);
      images.bytes(data);
    }
    records.ascii('8BIM');
    records.ascii(l.blend ?? 'norm');
    records.u8(l.opacity ?? 255);
    records.u8(l.clipping ? 1 : 0);
    records.u8((l.hidden ? 2 : 0) | 8);
    records.u8(0);
    const extra = new W();
    if (l.mask) {
      extra.u32(20);
      for (const v of [l.mask.rect.top, l.mask.rect.left, l.mask.rect.bottom, l.mask.rect.right]) extra.i32(v);
      extra.u8(l.mask.defaultColor ?? 0);
      extra.u8(l.mask.disabled ? 2 : 0);
      extra.u16(0);
    } else extra.u32(0);
    extra.u32(0); // blending ranges
    const name = [...l.name].map((c) => c.charCodeAt(0) & 0xff).slice(0, 255);
    extra.u8(name.length);
    extra.bytes(name);
    for (let p = 0; p < (4 - ((name.length + 1) % 4)) % 4; p++) extra.u8(0);
    const block = (key: string, body: W) => {
      extra.ascii('8BIM');
      extra.ascii(key);
      const len = body.length + (body.length % 2);
      extra.u32(len);
      extra.bytes(body.out());
      if (body.length % 2) extra.u8(0);
    };
    if (l.unicodeName !== undefined) {
      const b = new W();
      b.u32(l.unicodeName.length);
      for (const c of l.unicodeName) b.u16(c.charCodeAt(0));
      block('luni', b);
    }
    if (l.section) {
      const b = new W();
      b.u32(l.section);
      if (l.sectionBlend) {
        b.ascii('8BIM');
        b.ascii(l.sectionBlend);
      }
      block('lsct', b);
    }
    if (l.fillOpacity !== undefined) {
      const b = new W();
      b.u8(l.fillOpacity);
      b.bytes([0, 0, 0]);
      block('iOpa', b);
    }
    for (const k of l.keys ?? []) block(k, new W());
    records.u32(extra.length);
    records.bytes(extra.out());
  }
  const layerInfo = new W();
  const body = [...records.out(), ...images.out()];
  if (body.length % 2) body.push(0);
  const lmBody = new W();
  if (version === 2) lmBody.u64(body.length);
  else lmBody.u32(body.length);
  lmBody.bytes(body);
  lmBody.u32(0); // global mask info
  layerInfo.bytes(lmBody.out());
  if (version === 2) w.u64(layerInfo.length);
  else w.u32(layerInfo.length);
  w.bytes(layerInfo.out());

  // Merged image, raw.
  const n = doc.width * doc.height;
  const comp0 = doc.composite ?? new Uint8Array(n * 4);
  w.u16(0);
  for (const off of [0, 1, 2, 3]) for (let i = 0; i < n; i++) w.u8(comp0[i * 4 + off]);
  return w.out();
}
