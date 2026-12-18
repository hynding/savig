import { describe, it, expect } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createProject } from '@savig/engine';
import { addRect, setKeyframe } from '../build';
import { createSymbol, withSymbol } from '../groups';
import { renderTextureAtlas, resolveAtlasSymbols } from './textureAtlas';

/** "Slider": a blue 20px square sliding x 0 -> 40 over 1s; "Dot": a static 10px square. */
function project() {
  let p = createProject({ width: 200, height: 100, name: 'Game Art' });
  p = addRect(p, { x: 0, y: 0, width: 20, height: 20, id: 'r', style: { fill: '#0000ff' } }).project;
  const slider = createSymbol(p, ['r'], { name: 'Slider' });
  p = withSymbol(slider.project, slider.symbolId, (inner) => {
    let q = setKeyframe(inner, { objectId: 'r', property: 'x', time: 0, value: 0 });
    q = setKeyframe(q, { objectId: 'r', property: 'x', time: 1, value: 40 });
    return { project: q };
  }).project;
  p = addRect(p, { x: 100, y: 50, width: 10, height: 10, id: 'd', style: { fill: '#ff0000' } }).project;
  const dot = createSymbol(p, ['d'], { name: 'Dot' });
  return { project: dot.project, slider: slider.symbolId, dot: dot.symbolId };
}

describe('renderTextureAtlas (resvg)', () => {
  it('packs each symbol as an animation of trimmed frames', () => {
    const { project: p } = project();
    const atlas = renderTextureAtlas(p, { fps: 4, padding: 1 });
    expect(Object.keys(atlas.atlas.animations)).toEqual(['Slider', 'Dot']);
    expect(atlas.atlas.animations.Slider).toHaveLength(4);
    expect(atlas.frameCount).toBe(5);
    expect(atlas.uniqueCount).toBe(2); // the slider's square looks the same in every frame once trimmed
    const first = atlas.atlas.frames.Slider_0000;
    expect(first.trimmed).toBe(true);
    expect(first.frame.w).toBeGreaterThanOrEqual(20);
    expect(first.frame.w).toBeLessThanOrEqual(22);
    // The square moves 10 units per frame inside the source frame.
    expect(atlas.atlas.frames.Slider_0001.spriteSourceSize.x - first.spriteSourceSize.x).toBeCloseTo(10, -0.5);
    const dot = atlas.atlas.frames.Dot_0000;
    expect(dot.frame.w).toBeGreaterThanOrEqual(10);
    expect(dot.frame.w).toBeLessThanOrEqual(12);
    expect(atlas.warnings).toEqual([]);
    const v = new DataView(atlas.png.buffer, atlas.png.byteOffset);
    expect([v.getUint32(16), v.getUint32(20)]).toEqual([atlas.width, atlas.height]);
    const files = unzipSync(atlas.zip());
    expect(Object.keys(files).sort()).toEqual(['Game-Art.json', 'Game-Art.png']);
    expect(JSON.parse(strFromU8(files['Game-Art.json'])).meta.image).toBe('Game-Art.png');
  });

  it('picks symbols by id or name and refuses unknown ones', () => {
    const { project: p, slider, dot } = project();
    expect(resolveAtlasSymbols(p, ['dot', slider])).toEqual([dot, slider]);
    expect(resolveAtlasSymbols(p, [])).toBeUndefined();
    expect(() => resolveAtlasSymbols(p, ['Nope'])).toThrow(/Nope/);
    const only = renderTextureAtlas(p, { symbols: ['Dot'], scale: 2 });
    expect(Object.keys(only.atlas.animations)).toEqual(['Dot']);
    expect(only.atlas.frames.Dot_0000.frame.w).toBeGreaterThanOrEqual(20);
  });
});
