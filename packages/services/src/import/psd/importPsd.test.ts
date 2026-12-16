import { describe, expect, it } from 'vitest';
import { unzlibSync } from 'fflate';
import type { ImageAsset, Project } from '@savig/engine';
import { PsdImportError } from '../../errors';
import { importPsd, isPsd } from './importPsd';
import { readPsd } from './readPsd';
import { writePsd, type FixtureLayer } from './psdFixture';

const solid = (w: number, h: number, c: [number, number, number, number]) => {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) out.set(c, i * 4);
  return out;
};
const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

/** Decode one of our own PNGs (8-bit RGBA) back to pixels. */
function decodePng(dataUrl: string): { width: number; height: number; pixels: Uint8Array } {
  const b = Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0));
  const v = new DataView(b.buffer);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat: number[] = [];
  while (pos < b.length) {
    const len = v.getUint32(pos);
    const type = String.fromCharCode(...b.subarray(pos + 4, pos + 8));
    if (type === 'IHDR') {
      width = v.getUint32(pos + 8);
      height = v.getUint32(pos + 12);
    } else if (type === 'IDAT') idat.push(...b.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  const raw = unzlibSync(new Uint8Array(idat));
  const stride = width * 4;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const cur = raw[y * (stride + 1) + 1 + x];
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const up = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0;
      const p = a + up - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - up);
      const pc = Math.abs(p - c);
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      px[y * stride + x] = (cur + pred) & 0xff;
    }
  }
  return { width, height, pixels: px };
}

const assetOf = (p: Project, objName: string) => {
  const o = p.objects.find((x) => x.name === objName)!;
  return { obj: o, asset: p.assets.find((a) => a.id === o.assetId) as ImageAsset };
};

describe('readPsd', () => {
  const layers: FixtureLayer[] = [
    { name: 'Back', rect: rect(0, 0, 8, 6), rgba: solid(8, 6, [255, 0, 0, 255]) },
    { name: 'Dot', rect: rect(2, 1, 5, 4), rgba: Uint8Array.from({ length: 36 }, (_v, i) => (i * 37) & 0xff) },
  ];

  it('reads every compression to the same pixels', () => {
    const docs = ([0, 1, 2, 3] as const).map((compression) => readPsd(writePsd({ width: 8, height: 6, layers, compression })));
    for (const d of docs) {
      expect(d).toMatchObject({ width: 8, height: 6, depth: 8, colorMode: 'rgb' });
      expect(d.layers.map((l) => l.name)).toEqual(['Back', 'Dot']);
      expect(d.layers[1].rect).toEqual({ top: 1, left: 2, bottom: 4, right: 5 });
      expect(Array.from(d.layers[1].rgba!)).toEqual(Array.from(layers[1].rgba!));
    }
  });

  it('reads the large-document (PSB) variant', () => {
    const d = readPsd(writePsd({ width: 8, height: 6, layers, version: 2 }));
    expect(d.version).toBe(2);
    expect(Array.from(d.layers[1].rgba!)).toEqual(Array.from(layers[1].rgba!));
  });

  it('refuses files that are not Photoshop documents, damaged or in other colour modes', () => {
    expect(isPsd(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(() => readPsd(new TextEncoder().encode('hello there, this is not a psd file'))).toThrow(PsdImportError);
    const good = writePsd({ width: 8, height: 6, layers });
    expect(() => readPsd(good.subarray(0, 60))).toThrow(/truncated or damaged/);
    const lab = new Uint8Array(good);
    lab[25] = 9;
    expect(() => readPsd(lab)).toThrow(/Lab colour mode is not supported/);
  });

  it('damaged files only ever fail with PsdImportError', () => {
    const good = writePsd({ width: 8, height: 6, layers, compression: 1 });
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let n = 0; n < 300; n++) {
      const bad = new Uint8Array(good.subarray(0, 26 + Math.floor(rand() * (good.length - 26))));
      for (let k = 0; k < 4; k++) bad[26 + Math.floor(rand() * (bad.length - 26))] = Math.floor(rand() * 256);
      try {
        importPsd(bad);
      } catch (err) {
        expect(err).toBeInstanceOf(PsdImportError);
      }
    }
  });
});

describe('importPsd', () => {
  it('places each layer as a bitmap where it sat, with opacity, blend mode and visibility', () => {
    const { project, warnings } = importPsd(writePsd({
      width: 8,
      height: 6,
      layers: [
        { name: 'Back', rect: rect(0, 0, 8, 6), rgba: solid(8, 6, [255, 0, 0, 255]) },
        { name: 'Dot', unicodeName: 'Dót', rect: rect(2, 1, 5, 4), rgba: solid(3, 3, [0, 0, 255, 255]), opacity: 128, fillOpacity: 128, blend: 'mul ' },
        { name: 'Off', rect: rect(0, 0, 2, 2), rgba: solid(2, 2, [0, 255, 0, 255]), hidden: true },
        { name: 'Empty' },
      ],
    }), { name: 'Poster' });
    expect(warnings).toEqual([]);
    expect(project.meta).toMatchObject({ name: 'Poster', width: 8, height: 6 });
    expect([...project.objects].sort((a, b) => b.zOrder - a.zOrder).map((o) => o.name)).toEqual(['Off', 'Dót', 'Back']);
    const dot = assetOf(project, 'Dót');
    expect(dot.obj.base).toMatchObject({ x: 2, y: 1, opacity: Math.round((128 / 255) ** 2 * 1000) / 1000 });
    expect(dot.obj.blendMode).toBe('multiply');
    expect(dot.asset).toMatchObject({ kind: 'image', mimeType: 'image/png', width: 3, height: 3 });
    expect(Array.from(decodePng(dot.asset.dataUrl).pixels.subarray(0, 4))).toEqual([0, 0, 255, 255]);
    expect(assetOf(project, 'Off').obj.hidden).toBe(true);
  });

  it('turns layer groups into groups, with the group\'s visibility, blend and opacity', () => {
    const { project } = importPsd(writePsd({
      width: 10,
      height: 10,
      layers: [
        { name: '</Layer group>', section: 3 },
        { name: 'Arm', rect: rect(0, 0, 2, 2), rgba: solid(2, 2, [9, 9, 9, 255]), opacity: 128 },
        { name: 'Inner end', section: 3 },
        { name: 'Hand', rect: rect(4, 4, 6, 6), rgba: solid(2, 2, [9, 9, 9, 255]) },
        { name: 'Fingers', section: 2, sectionBlend: 'pass' },
        { name: 'Arms', section: 1, opacity: 128, hidden: true, sectionBlend: 'scrn' },
        { name: 'Top', rect: rect(0, 0, 1, 1), rgba: solid(1, 1, [1, 1, 1, 255]) },
      ],
    }));
    const arms = project.objects.find((o) => o.name === 'Arms')!;
    const fingers = project.objects.find((o) => o.name === 'Fingers')!;
    expect(arms).toMatchObject({ isGroup: true, hidden: true, blendMode: 'screen' });
    expect(fingers).toMatchObject({ isGroup: true, parentId: arms.id });
    expect('blendMode' in fingers).toBe(false);
    expect(assetOf(project, 'Hand').obj).toMatchObject({ parentId: fingers.id, base: { opacity: 0.502 } });
    expect(assetOf(project, 'Arm').obj).toMatchObject({ parentId: arms.id, base: { opacity: Math.round((128 / 255) ** 2 * 1000) / 1000 } });
    expect(project.objects.find((o) => o.name === 'Top')!.parentId).toBeUndefined();
    // Drawing order: the group sits between Top (above) and nothing else; Hand above Arm.
    const z = (n: string) => project.objects.find((o) => o.name === n)!.zOrder;
    expect(z('Top')).toBeGreaterThan(z('Arms'));
    expect(z('Hand')).toBeGreaterThan(z('Arm'));
  });

  it('bakes layer masks, group masks and clipping masks into the bitmap', () => {
    const half = new Uint8Array(4 * 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) half[y * 4 + x] = 255;
    const { project } = importPsd(writePsd({
      width: 8,
      height: 8,
      layers: [
        { name: 'Masked', rect: rect(0, 0, 4, 4), rgba: solid(4, 4, [200, 0, 0, 255]), mask: { rect: rect(0, 0, 4, 4), pixels: half } },
        { name: 'Ignored', rect: rect(4, 4, 8, 8), rgba: solid(4, 4, [0, 200, 0, 255]), mask: { rect: rect(4, 4, 8, 8), pixels: new Uint8Array(16), disabled: true } },
        { name: 'Base', rect: rect(5, 0, 7, 2), rgba: solid(2, 2, [1, 2, 3, 255]) },
        { name: 'Clipped', rect: rect(0, 0, 8, 8), rgba: solid(8, 8, [0, 0, 200, 255]), clipping: true },
      ],
    }));
    const masked = assetOf(project, 'Masked');
    expect(masked.asset).toMatchObject({ width: 2, height: 4 });
    expect(masked.obj.base).toMatchObject({ x: 0, y: 0 });
    expect(assetOf(project, 'Ignored').asset).toMatchObject({ width: 4, height: 4 });
    const clipped = assetOf(project, 'Clipped');
    expect(clipped.asset).toMatchObject({ width: 2, height: 2 });
    expect(clipped.obj.base).toMatchObject({ x: 5, y: 0 });
  });

  it('warns once about what stays behind and leaves adjustment layers out', () => {
    const { project, warnings } = importPsd(writePsd({
      width: 4,
      height: 4,
      layers: [
        { name: 'Title', rect: rect(0, 0, 4, 4), rgba: solid(4, 4, [0, 0, 0, 255]), keys: ['TySh', 'lfx2'] },
        { name: 'Curves', rect: rect(0, 0, 4, 4), rgba: solid(4, 4, [0, 0, 0, 255]), keys: ['curv'] },
        { name: 'Burn', rect: rect(0, 0, 4, 4), rgba: solid(4, 4, [0, 0, 0, 255]), blend: 'lbrn' },
      ],
    }));
    expect(project.objects.map((o) => o.name).sort()).toEqual(['Burn', 'Title']);
    expect(warnings).toEqual([
      'Layer effects (shadows, strokes, glows) are not imported.',
      'Text layers were imported as pictures.',
      'Adjustment layers are left out.',
      'Blend mode "Linear Burn" was drawn as Normal.',
    ]);
  });

  it('uses the merged image when the document has no layers', () => {
    const composite = solid(3, 2, [10, 20, 30, 255]);
    const { project } = importPsd(writePsd({ width: 3, height: 2, layers: [], composite }));
    expect(project.objects).toHaveLength(1);
    const bg = assetOf(project, 'Background');
    expect(bg.asset).toMatchObject({ width: 3, height: 2 });
    expect(Array.from(decodePng(bg.asset.dataUrl).pixels.subarray(0, 4))).toEqual([10, 20, 30, 255]);
  });
});
