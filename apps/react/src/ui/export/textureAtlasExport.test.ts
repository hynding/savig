import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createKeyframe, createProject, createSceneObject, createSymbolAsset, createVectorAsset } from '@savig/engine';
import { exportTextureAtlas, textureAtlasPlan } from './textureAtlasExport';

function project() {
  const sq = createVectorAsset('rect', { id: 'sq' });
  const o = createSceneObject('sq', { id: 'w1', tracks: { x: [createKeyframe(0, 0), createKeyframe(0.5, 30)] } });
  o.shapeBase = { width: 20, height: 20 };
  const walk = createSymbolAsset({ id: 'walk', name: 'Walk', objects: [o] });
  const p = createProject();
  return { ...p, meta: { ...p.meta, name: 'Hero' }, assets: [sq, walk] };
}

describe('exportTextureAtlas (browser half, fake rasterizer)', () => {
  it('measures the symbol over its frames and renders each clip at the planned size', async () => {
    const plan = textureAtlasPlan(project(), { fps: 4 });
    expect(plan.clips[0].times).toHaveLength(2);
    // Frames at t=0 and 0.25 draw x 0..35 (it moves 15) and y 0..20, plus a 4-unit margin.
    expect(plan.clips[0].box).toEqual({ x: -4, y: -4, width: 43, height: 28 });

    const calls: [number, number, string][] = [];
    const progress: number[] = [];
    const result = await exportTextureAtlas(project(), { fps: 4 }, (f) => progress.push(f), new AbortController().signal, {
      makeFrameSource: () => ({ frameSvg: (t) => `<svg data-t="${t}"/>` }),
      rasterizeRgba: async (_svg, width, height, background) => {
        calls.push([width, height, background]);
        const pixels = new Uint8Array(width * height * 4);
        pixels.set([255, 0, 0, 255], (10 * width + 10) * 4);
        return { width, height, pixels };
      },
    });
    expect(calls).toEqual([[43, 28, 'transparent'], [43, 28, 'transparent']]);
    expect(progress.at(-1)).toBe(1);
    expect(result!.filename).toBe('Hero-atlas.zip');
    expect(result!.uniqueCount).toBe(1);
    const files = unzipSync(result!.bytes);
    expect(JSON.parse(strFromU8(files['Hero.json'])).animations).toEqual({ Walk: ['Walk_0000', 'Walk_0001'] });
  });

  it('resolves null when cancelled', async () => {
    const abort = new AbortController();
    abort.abort();
    expect(await exportTextureAtlas(project(), {}, () => {}, abort.signal, { makeFrameSource: () => ({ frameSvg: () => '' }) })).toBeNull();
  });
});
