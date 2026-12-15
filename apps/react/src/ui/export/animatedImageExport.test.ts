// APNG / animated WebP export orchestration (roadmap 17, spec 2026-12-15-apng-webp-export).
import { describe, expect, it, vi } from 'vitest';
import { createKeyframe, createProject, createSceneObject } from '@savig/engine';
import { animatedImagePlan, exportAnimatedImage } from './animatedImageExport';
import type { GifExportDeps } from './gifExport';

const svgAsset = {
  id: 'a', kind: 'svg' as const, name: 'box', viewBox: '0 0 10 10', width: 10, height: 10,
  normalizedContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
};
function project1s() {
  const obj = createSceneObject('a', { id: 'o1', tracks: { x: [createKeyframe(0, 0), createKeyframe(1, 10)] } });
  return { ...createProject(), assets: [svgAsset], objects: [obj] };
}
/** Frames that change on every other call (so pairs merge). */
function fakeDeps() {
  let n = 0;
  const backgrounds: string[] = [];
  const deps: Partial<GifExportDeps> = {
    makeFrameSource: () => ({ frameSvg: (t: number) => `<svg data-t="${t}"/>` }),
    rasterizeRgba: vi.fn(async (_svg: string, width: number, height: number, background: string) => {
      backgrounds.push(background);
      const pixels = new Uint8Array(width * height * 4);
      const k = Math.floor(n++ / 2);
      pixels[k * 4] = 255;
      pixels[k * 4 + 3] = 255;
      return { width, height, pixels };
    }),
  };
  return { deps, backgrounds };
}
const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n));

describe('animatedImagePlan', () => {
  it('clamps fps to 1..60 and width to 16..3840 keeping the aspect', () => {
    const p = project1s();
    expect(animatedImagePlan(p, { fps: 100, width: 9999 })).toMatchObject({ fps: 60, width: 3840, frameCount: 60 });
    expect(animatedImagePlan(p, { fps: NaN, width: NaN })).toMatchObject({ fps: p.meta.fps, width: p.meta.width });
  });
});

describe('exportAnimatedImage', () => {
  it('APNG: transparent by default, loops, merges identical frames', async () => {
    const { deps, backgrounds } = fakeDeps();
    const progress: number[] = [];
    const r = (await exportAnimatedImage(project1s(), { format: 'apng', fps: 4, width: 40, loop: true }, (f) => progress.push(f), new AbortController().signal, deps))!;
    expect(r.mime).toBe('image/apng');
    expect(r.filename).toMatch(/\.png$/);
    expect(ascii(r.bytes, 1, 3)).toBe('PNG');
    expect(ascii(r.bytes, 37)).toBe('acTL');
    expect(new DataView(r.bytes.buffer).getUint32(41)).toBe(2); // 4 frames, pairs merged
    expect(new DataView(r.bytes.buffer).getUint32(45)).toBe(0); // loop forever
    expect(backgrounds.every((b) => b === 'transparent')).toBe(true);
    expect(progress.at(-1)).toBe(1);
  });

  it('WebP: plays once when loop is off, and uses a background when given', async () => {
    const { deps, backgrounds } = fakeDeps();
    const r = (await exportAnimatedImage(project1s(), { format: 'webp', fps: 4, width: 40, loop: false, background: 'white' }, () => {}, new AbortController().signal, deps))!;
    expect(r.mime).toBe('image/webp');
    expect(ascii(r.bytes, 8)).toBe('WEBP');
    expect(ascii(r.bytes, 30)).toBe('ANIM');
    expect(new DataView(r.bytes.buffer).getUint16(42, true)).toBe(1);
    expect(backgrounds[0]).toBe('white');
  });

  it('cancel resolves null; zero duration throws', async () => {
    const { deps } = fakeDeps();
    const ac = new AbortController();
    ac.abort();
    expect(await exportAnimatedImage(project1s(), { format: 'webp', fps: 4, width: 40, loop: true }, () => {}, ac.signal, deps)).toBeNull();
    await expect(exportAnimatedImage(createProject(), { format: 'apng', fps: 4, width: 40, loop: true }, () => {}, new AbortController().signal, deps)).rejects.toThrow(/zero duration/);
  });
});
