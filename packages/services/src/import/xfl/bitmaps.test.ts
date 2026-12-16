import { describe, expect, it } from 'vitest';
import { strToU8, zlibSync } from 'fflate';
import type { ImageAsset, VectorAsset } from '@savig/engine';
import { encodeRgbaPng } from '../../export/apng';
import { decodeLosslessDat, imageSize } from './bitmaps';
import { importXfl } from './importXfl';

/** Animate's lossless cache for a 2x1 picture: an opaque red pixel and a half-transparent green one. */
function dat(compressed: boolean): Uint8Array {
  const rows = new Uint8Array([255, 255, 0, 0, /* premultiplied */ 128, 0, 128, 0]);
  const head = new Uint8Array(26);
  const dv = new DataView(head.buffer);
  head[0] = 0x03;
  head[1] = 0x05;
  dv.setUint16(2, 8, true);
  dv.setUint16(4, 2, true);
  dv.setUint16(6, 1, true);
  dv.setUint32(12, 40, true);
  dv.setUint32(20, 20, true);
  head[24] = 1;
  head[25] = compressed ? 1 : 0;
  if (!compressed) return new Uint8Array([...head, 0, 0, 0, 0, 0, 0, 0, 0, ...rows]);
  const z = zlibSync(rows);
  return new Uint8Array([...head, z.length & 255, z.length >> 8, ...z, 0, 0]);
}

describe('bitmaps', () => {
  it('decodes the lossless cache, compressed or raw, undoing premultiplication', () => {
    for (const c of [true, false]) {
      expect(decodeLosslessDat(dat(c))).toEqual({ width: 2, height: 1, pixels: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128]) });
    }
    expect(decodeLosslessDat(new Uint8Array(10))).toBeUndefined();
  });

  it('reads sizes from PNG and JPEG headers', () => {
    expect(imageSize(encodeRgbaPng({ width: 3, height: 2, pixels: new Uint8Array(24) }))).toEqual({ width: 3, height: 2 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 7, 0, 9, 3, 0, 0, 0]);
    expect(imageSize(jpeg)).toEqual({ width: 9, height: 7 });
  });

  it('imports bitmap instances and bitmap fills, from the library or the cache', () => {
    const png = encodeRgbaPng({ width: 4, height: 2, pixels: new Uint8Array(32).fill(200) });
    const doc = `<DOMDocument width="100" height="100">
      <media>
        <DOMBitmapItem name="art/a.png" href="art/a.png" bitmapDataHRef="M 1 1.dat" allowSmoothing="false"/>
        <DOMBitmapItem name="b.png" href="b.png" bitmapDataHRef="M 2 2.dat"/>
      </media>
      <timelines><DOMTimeline><layers><DOMLayer name="L"><frames><DOMFrame index="0"><elements>
        <DOMBitmapInstance libraryItemName="art/a.png"><matrix><Matrix a="2" d="2" tx="5" ty="6"/></matrix></DOMBitmapInstance>
        <DOMShape><fills><FillStyle index="1"><BitmapFill bitmapPath="b.png"><matrix><Matrix a="40" d="40" tx="3" ty="4"/></matrix></BitmapFill></FillStyle></fills>
          <edges><Edge fillStyle1="1" edges="!0 0|2000 0|2000 2000|0 2000|0 0"/></edges></DOMShape>
      </elements></DOMFrame></frames></DOMLayer></layers></DOMTimeline></timelines></DOMDocument>`;
    const r = importXfl(new Map([['DOMDocument.xml', strToU8(doc)], ['LIBRARY/art/a.png', png], ['bin/M 2 2.dat', dat(true)]]));
    expect(r.warnings).toEqual([]);
    const images = r.project.assets.filter((a) => a.kind === 'image') as ImageAsset[];
    expect(images.map((i) => [i.name, i.width, i.height, i.mimeType, i.smoothing])).toEqual([['a.png', 4, 2, 'image/png', false], ['b.png', 2, 1, 'image/png', undefined]]);
    const pic = r.project.objects.find((o) => o.assetId === images[0].id)!;
    expect(pic.base).toMatchObject({ x: 5, y: 6, scaleX: 2, scaleY: 2 });
    const fill = r.project.assets.find((a) => a.kind === 'vector') as VectorAsset;
    expect(fill.style.fillBitmap).toEqual({ imageId: images[1].id, x: 3, y: 4, scale: 2 });
  });
});
