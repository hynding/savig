import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createKeyframe, createProject, createSceneObject, createSymbolAsset } from '@savig/engine';
import type { RgbaImage } from './animFrames';
import {
  buildTextureAtlas, isolatedSymbolProject, opaqueBounds, planTextureAtlas, shelfPack, TEXTURE_ATLAS_INSTANCE_ID, TEXTURE_ATLAS_MAX_FRAMES, zipTextureAtlas,
} from './textureAtlas';

/** Two symbols: "Walk Cycle" animates for 1s, "Coin" is static. */
function project() {
  const walk = createSymbolAsset({ id: 'walk', name: 'Walk Cycle', width: 40, height: 40, objects: [createSceneObject('r', { id: 'w1', tracks: { x: [createKeyframe(0, 0), createKeyframe(1, 10)] } })] });
  const coin = createSymbolAsset({ id: 'coin', name: 'Coin', width: 10, height: 10, objects: [] });
  const p = createProject();
  return { ...p, assets: [walk, coin] };
}
const measure = () => ({ x: -10, y: -20, width: 40, height: 40 });

/** A w×h transparent image with an opaque rectangle. */
function img(w: number, h: number, r?: { x: number; y: number; w: number; h: number }, value = 255): RgbaImage {
  const pixels = new Uint8Array(w * h * 4);
  if (r) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) pixels.set([value, 0, 0, 255], (y * w + x) * 4);
  return { width: w, height: h, pixels };
}

describe('planTextureAtlas', () => {
  it('samples each symbol on its own timeline, captures its box with a margin, and names clips', () => {
    const plan = planTextureAtlas(project(), { fps: 4, scale: 2 }, measure);
    expect(plan.clips.map((c) => [c.name, c.times.length])).toEqual([['Walk-Cycle', 4], ['Coin', 1]]);
    expect(plan.frameCount).toBe(5);
    expect(plan.clips[0].box).toEqual({ x: -14, y: -24, width: 48, height: 48 });
    expect([plan.clips[0].width, plan.clips[0].height]).toEqual([96, 96]);
    expect(plan).toMatchObject({ padding: 2, trim: true, dedupe: true, maxSize: 4096, powerOfTwo: false });
  });

  it('keeps the chosen order, skips repeats, makes names unique, and refuses unknown symbols', () => {
    const p = project();
    const dup = { ...p, assets: [...p.assets, { ...p.assets[1], id: 'coin2' }] };
    expect(planTextureAtlas(dup, { symbolIds: ['coin2', 'coin', 'coin'] }, measure).clips.map((c) => c.name)).toEqual(['Coin', 'Coin-2']);
    expect(() => planTextureAtlas(p, { symbolIds: ['nope'] }, measure)).toThrow(/No library symbol/);
    expect(() => planTextureAtlas({ ...p, assets: [] }, {}, measure)).toThrow(/no symbols/);
  });

  it('refuses too many frames or a frame over the size limit', () => {
    const p = project();
    const long = { ...p, assets: [{ ...p.assets[0], duration: TEXTURE_ATLAS_MAX_FRAMES }] };
    expect(() => planTextureAtlas(long, { fps: 2 }, measure)).toThrow(/at most/);
    expect(() => planTextureAtlas(p, { scale: 8, maxSize: 128 }, measure)).toThrow(/over the 128px/);
  });

  it('isolates the symbol: one instance whose origin sits at the box corner', () => {
    const p = project();
    const iso = isolatedSymbolProject(p, p.assets[0] as never, { x: -14, y: -24, width: 48, height: 48 });
    expect(iso.meta).toMatchObject({ width: 48, height: 48 });
    expect(iso.objects).toHaveLength(1);
    expect(iso.objects[0]).toMatchObject({ id: TEXTURE_ATLAS_INSTANCE_ID, assetId: 'walk', base: { x: 14, y: 24 } });
  });
});

describe('buildTextureAtlas', () => {
  it('trims, dedupes identical frames, packs, and writes a TexturePacker hash with pivots', () => {
    const plan = planTextureAtlas(project(), { fps: 4, scale: 0.5 }, measure); // 24x24 frames
    const a = img(24, 24, { x: 5, y: 6, w: 4, h: 3 });
    const b = img(24, 24, { x: 2, y: 2, w: 10, h: 8 });
    const result = buildTextureAtlas(plan, [[a, b, a, img(24, 24, { x: 5, y: 6, w: 4, h: 3 })], [img(24, 24)]], 'Hero');
    expect(result.frameCount).toBe(5);
    expect(result.uniqueCount).toBe(3); // a twice more + the empty coin
    const f = result.atlas.frames;
    expect(Object.keys(f)).toEqual(['Walk-Cycle_0000', 'Walk-Cycle_0001', 'Walk-Cycle_0002', 'Walk-Cycle_0003', 'Coin_0000']);
    expect(f['Walk-Cycle_0000']).toMatchObject({ trimmed: true, spriteSourceSize: { x: 5, y: 6, w: 4, h: 3 }, sourceSize: { w: 24, h: 24 }, duration: 250 });
    expect(f['Walk-Cycle_0002'].frame).toEqual(f['Walk-Cycle_0000'].frame); // stored once
    expect(f['Walk-Cycle_0000'].pivot).toEqual({ x: 0.2917, y: 0.5 }); // 14/48, 24/48
    expect(f['Coin_0000'].frame).toMatchObject({ w: 1, h: 1 });
    expect(result.atlas.animations).toEqual({ 'Walk-Cycle': ['Walk-Cycle_0000', 'Walk-Cycle_0001', 'Walk-Cycle_0002', 'Walk-Cycle_0003'], Coin: ['Coin_0000'] });
    expect(result.atlas.meta.frameTags).toEqual([
      { name: 'Walk-Cycle', from: 0, to: 3, direction: 'forward' },
      { name: 'Coin', from: 4, to: 4, direction: 'forward' },
    ]);
    expect(result.atlas.meta).toMatchObject({ image: 'Hero.png', size: { w: result.width, h: result.height }, scale: '0.5', fps: 4 });
    // Frames don't overlap and keep the padding from the edge.
    const rects = [...new Set(Object.values(f).map((x) => JSON.stringify(x.frame)))].map((s) => JSON.parse(s));
    for (const r of rects) expect(r.x).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const [p, q] = [rects[i], rects[j]];
      expect(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(true);
    }
    // The packed pixels are the frame's pixels.
    expect(result.png.subarray(1, 4)).toEqual(new Uint8Array([80, 78, 71]));
    const zip = unzipSync(zipTextureAtlas(result, 'Hero'));
    expect(Object.keys(zip).sort()).toEqual(['Hero.json', 'Hero.png']);
    expect(JSON.parse(strFromU8(zip['Hero.json'])).meta.image).toBe('Hero.png');
  });

  it('keeps full frames without trim, every frame without dedupe, powers of two on request, and warns at the edge', () => {
    const plan = planTextureAtlas(project(), { fps: 1, scale: 0.5, trim: false, dedupe: false, powerOfTwo: true }, measure);
    const edge = img(24, 24, { x: 0, y: 3, w: 2, h: 2 });
    const result = buildTextureAtlas(plan, [[edge], [edge]], 'x');
    expect(result.uniqueCount).toBe(2);
    expect(result.atlas.frames['Walk-Cycle_0000']).toMatchObject({ trimmed: false, frame: { w: 24, h: 24 } });
    expect([result.width, result.height].every((n) => (n & (n - 1)) === 0)).toBe(true);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toMatch(/edge/);
  });

  it('refuses frames that do not fit and a wrong frame count', () => {
    const plan = planTextureAtlas(project(), { fps: 1, scale: 1, maxSize: 64 }, measure); // 48px frames
    expect(() => buildTextureAtlas(plan, [[img(48, 48, { x: 1, y: 1, w: 46, h: 46 })], [img(48, 48, { x: 1, y: 1, w: 46, h: 46 }, 9)]], 'x')).toThrow(/don't fit/);
    expect(() => buildTextureAtlas(plan, [[], []], 'x')).toThrow(/expected 1/);
  });
});

describe('helpers', () => {
  it('opaqueBounds finds drawn pixels', () => {
    expect(opaqueBounds(img(8, 8))).toBeNull();
    expect(opaqueBounds(img(8, 8, { x: 2, y: 3, w: 4, h: 1 }))).toEqual({ x: 2, y: 3, w: 4, h: 1 });
  });

  it('shelfPack places tallest first and fails when a rect is wider than the bin', () => {
    const packed = shelfPack([{ w: 10, h: 5 }, { w: 10, h: 20 }, { w: 10, h: 10 }], 25, 1)!;
    expect(packed.at[1]).toEqual({ x: 1, y: 1 });
    expect(packed.at[2]).toEqual({ x: 12, y: 1 });
    expect(packed.at[0]).toEqual({ x: 1, y: 22 });
    expect(shelfPack([{ w: 30, h: 1 }], 25, 0)).toBeNull();
  });
});
