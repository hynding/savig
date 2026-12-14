import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { createProject, createSceneObject, createSymbolAsset } from '@savig/engine';
import { freeLottiePrefix, importLottieAsSymbol, importLottieBytes, projectIds } from './lottieSymbol';
import { isDotLottieArchive } from './dotLottie';
import { loadProjectOrSvg, isLottieData } from '../../persistence/openFile';
import { saveSavig } from '../../persistence/savig';

const rectLayer = {
  ddd: 0, ind: 1, ty: 4, nm: 'Box', sr: 1, ip: 0, op: 60, st: 0, bm: 0, ao: 0,
  ks: { a: { a: 0, k: [0, 0] }, p: { a: 0, k: [50, 50] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
  shapes: [
    { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [40, 40] }, r: { a: 0, k: 0 } },
    { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
  ],
};
const anim = { v: '5.7.0', fr: 30, ip: 0, op: 45, w: 200, h: 100, nm: 'Box anim', ddd: 0, assets: [], layers: [rectLayer] };
const json = JSON.stringify(anim);

describe('Lottie as a symbol', () => {
  it('picks a prefix no id in the document starts with', () => {
    expect(freeLottiePrefix(new Set(['a', 'b']))).toBe('lottie-');
    expect(freeLottiePrefix(new Set(['lottie-symbol']))).toBe('lottie2-');
    expect(freeLottiePrefix(new Set(['lottie-x', 'lottie2-y']))).toBe('lottie3-');
  });

  it('collects ids from scenes, assets and symbol contents', () => {
    const p = createProject();
    p.objects.push(createSceneObject('a', { id: 'root-obj' }));
    p.assets.push(createSymbolAsset({ id: 'sym', objects: [createSceneObject('a', { id: 'inner' })] }));
    p.scenes = [{ id: 'scene-1', name: 'S', duration: 1, objects: [createSceneObject('a', { id: 'scene-obj' })] }];
    expect([...projectIds(p)].sort()).toEqual(['inner', 'root-obj', 'scene-1', 'scene-obj', 'sym']);
  });

  it('wraps the animation in a symbol sized and timed like its stage', () => {
    const { symbol, assets, warnings } = importLottieAsSymbol(strToU8(json), createProject());
    expect(warnings).toEqual([]);
    expect(symbol).toMatchObject({ id: 'lottie-symbol', kind: 'symbol', name: 'Box anim', width: 200, height: 100, duration: 1.5 });
    expect(symbol.objects.length).toBeGreaterThan(0);
    const used = new Set(symbol.objects.map((o) => o.assetId).filter(Boolean));
    for (const id of used) expect(assets.some((a) => a.id === id)).toBe(true);
    expect([...symbol.objects.map((o) => o.id), ...assets.map((a) => a.id)].every((id) => id.startsWith('lottie-'))).toBe(true);
  });

  it('never collides when the same file is imported twice', () => {
    const p = createProject();
    const first = importLottieAsSymbol(json, p, { name: 'One' });
    const merged = { ...p, assets: [...p.assets, ...first.assets, first.symbol] };
    const second = importLottieAsSymbol(json, merged);
    expect(second.symbol.id).toBe('lottie2-symbol');
    const firstIds = projectIds(merged);
    for (const id of [...second.symbol.objects.map((o) => o.id), ...second.assets.map((a) => a.id)]) expect(firstIds.has(id)).toBe(false);
    expect(first.symbol.name).toBe('One');
  });

  it('reads JSON text, JSON bytes and dotLottie archives', () => {
    const zip = zipSync({ 'manifest.json': strToU8('{"animations":[{"id":"x"}]}'), 'animations/x.json': strToU8(json) });
    for (const src of [json, strToU8(json), zip]) expect(importLottieBytes(src).project.meta.width).toBe(200);
  });
});

describe('opening a Lottie as a document', () => {
  it('recognises Lottie JSON', () => {
    expect(isLottieData(anim)).toBe(true);
    expect(isLottieData({ meta: {}, assets: [] })).toBe(false);
    expect(isLottieData([anim])).toBe(false);
    const opened = loadProjectOrSvg(strToU8(json));
    expect(opened.kind).toBe('lottie');
    if (opened.kind === 'lottie') expect(opened.result.project.meta.name).toBe('Box anim');
  });

  it('tells a dotLottie archive from a .savig', () => {
    const zip = zipSync({ 'manifest.json': strToU8('{}'), 'animations/a.json': strToU8(json) });
    expect(isDotLottieArchive(zip)).toBe(true);
    expect(loadProjectOrSvg(zip).kind).toBe('lottie');
    const savig = saveSavig({ project: createProject(), binaries: {} });
    expect(isDotLottieArchive(savig)).toBe(false);
    expect(loadProjectOrSvg(savig).kind).toBe('project');
    expect(isDotLottieArchive(strToU8('not a zip'))).toBe(false);
  });

  it('still refuses JSON that is not a Lottie', () => {
    expect(() => loadProjectOrSvg(strToU8('{"hello":1}'))).toThrow(/neither/);
  });
});
