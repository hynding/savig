import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { createProject } from '@savig/engine';
import { addRect, setKeyframe } from '../build';
import { renderAnimatedImage, renderFrameSequence } from './animatedImage';

function moving() {
  let p = addRect(createProject({ width: 200, height: 100 }), { x: 10, y: 25, width: 40, height: 40, id: 'r', style: { fill: '#3366ff' } }).project;
  p = setKeyframe(p, { objectId: 'r', property: 'x', time: 0, value: 10 });
  p = setKeyframe(p, { objectId: 'r', property: 'x', time: 1, value: 150 });
  return p;
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const indexOf = (b: Uint8Array, tag: string) => {
  for (let i = 0; i + tag.length <= b.length; i++) if (ascii(b, i, tag.length) === tag) return i;
  return -1;
};

describe('renderAnimatedImage (roadmap 17)', () => {
  it('APNG: one frame per tick, looping, at the asked size', () => {
    const r = renderAnimatedImage(moving(), 'apng', { fps: 4, width: 100 });
    expect(r).toMatchObject({ fps: 4, width: 100, height: 50, frameCount: 4 });
    expect(Array.from(r.bytes.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
    const actl = indexOf(r.bytes, 'acTL');
    const v = new DataView(r.bytes.buffer, r.bytes.byteOffset);
    expect(v.getUint32(actl + 4)).toBe(4); // frames
    expect(v.getUint32(actl + 8)).toBe(0); // loop forever
    expect(v.getUint32(indexOf(r.bytes, 'IHDR') + 4)).toBe(100);
  });

  it('WebP: RIFF / ANIM with frames; play once', () => {
    const r = renderAnimatedImage(moving(), 'webp', { fps: 4, width: 64, loop: false });
    expect(ascii(r.bytes, 0, 4)).toBe('RIFF');
    expect(ascii(r.bytes, 8, 4)).toBe('WEBP');
    const anim = indexOf(r.bytes, 'ANIM');
    expect(anim).toBeGreaterThan(0);
    expect(r.bytes[anim + 8 + 4] | (r.bytes[anim + 8 + 5] << 8)).toBe(1); // loop count
    let frames = 0;
    for (let i = indexOf(r.bytes, 'ANMF'); i >= 0 && i < r.bytes.length; ) {
      frames++;
      const size = new DataView(r.bytes.buffer, r.bytes.byteOffset).getUint32(i + 4, true);
      i += 8 + size + (size & 1);
      if (ascii(r.bytes, i, 4) !== 'ANMF') break;
    }
    expect(frames).toBe(4);
  });

  it('refuses unknown formats and too many frames', () => {
    expect(() => renderAnimatedImage(moving(), 'gif' as never)).toThrow(/apng or webp/);
    const long = { ...moving(), meta: { ...moving().meta, duration: 120, durationMode: 'manual' as const } };
    expect(() => renderAnimatedImage(long, 'apng', { fps: 60, width: 16 })).toThrow(/frame limit/);
  });
});

describe('renderFrameSequence (roadmap 17)', () => {
  it('PNG frames with the editor names, a range and a zip', () => {
    const r = renderFrameSequence(moving(), { fps: 4, width: 50, from: 2, to: 3 });
    expect(r.files.map((f) => f.name)).toEqual([`${r.plan.stem}_0002.png`, `${r.plan.stem}_0003.png`]);
    expect(Array.from(r.files[0].bytes.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
    expect(Object.keys(unzipSync(r.zip()))).toEqual(r.files.map((f) => `${r.plan.stem}/${f.name}`));
  });

  it('SVG frames are static markup; JPEG is refused', () => {
    const r = renderFrameSequence(moving(), { format: 'svg', fps: 2 });
    expect(r.files).toHaveLength(2);
    const svg = new TextDecoder().decode(r.files[0].bytes);
    expect(svg).toMatch(/^<svg/);
    expect(svg).not.toContain('<script');
    expect(() => renderFrameSequence(moving(), { format: 'jpeg' })).toThrow(/browser/);
  });
});
