import { describe, expect, it } from 'vitest';
import { applyInkBottle } from './inkBottle';
import { createProject, createSceneObject, createVectorAsset } from './project';
import type { Project, TextAsset, VectorAsset } from './types';

function setup(): { p: Project; a: string; b: string } {
  const asset = createVectorAsset('rect', { id: 'v', style: { fill: '#f00', stroke: 'none', strokeWidth: 0, strokeSwatch: 'sw' } });
  const a = createSceneObject('v', { id: 'a' });
  const b = createSceneObject('v', { id: 'b', zOrder: 1 });
  const p = createProject();
  return { p: { ...p, assets: [asset], objects: [a, b] }, a: 'a', b: 'b' };
}

describe('applyInkBottle', () => {
  it('adds a stroke, forking a shared asset', () => {
    const { p } = setup();
    const r = applyInkBottle(p, 'a', { color: '#0000ff', width: 3 });
    if ('refused' in r) throw new Error(r.refused);
    const a = r.objects.find((o) => o.id === 'a')!;
    expect(a.assetId).not.toBe('v');
    const forked = r.assets.find((x) => x.id === a.assetId) as VectorAsset;
    expect(forked.style).toMatchObject({ stroke: '#0000ff', strokeWidth: 3, fill: '#f00' });
    expect(forked.style.strokeSwatch).toBeUndefined();
    expect((r.assets.find((x) => x.id === 'v') as VectorAsset).style.stroke).toBe('none');
  });

  it('keys the colour when auto-key is on, and refuses locked or non-shapes', () => {
    const { p } = setup();
    const solo = { ...p, objects: [p.objects[0]] };
    const r = applyInkBottle(solo, 'a', { color: '#00ff00', width: 2, keyAt: 1 });
    if ('refused' in r) throw new Error(r.refused);
    expect(r.objects[0].colorTracks?.stroke).toEqual([{ time: 1, value: '#00ff00', easing: 'linear' }]);
    expect((r.assets[0] as VectorAsset).style.stroke).toBe('#00ff00');
    const locked = { ...solo, objects: [{ ...solo.objects[0], locked: true }] };
    expect(applyInkBottle(locked, 'a', { color: '#000', width: 1 })).toEqual({ refused: 'locked' });
    const img = { ...solo, assets: [{ id: 'v', kind: 'image', name: 'i', mimeType: 'image/png', width: 1, height: 1 } as unknown as Project['assets'][number]] };
    expect(applyInkBottle(img, 'a', { color: '#000', width: 1 })).toEqual({ refused: 'not-a-shape' });
  });

  it('strokes text', () => {
    const text: TextAsset = { id: 't', kind: 'text', name: 'T', content: 'Hi', fontSize: 20, fill: '#000' };
    const p = { ...createProject(), assets: [text], objects: [createSceneObject('t', { id: 'o' })] };
    const r = applyInkBottle(p, 'o', { color: '#123456', width: 1.5 });
    if ('refused' in r) throw new Error(r.refused);
    expect(r.assets[0]).toMatchObject({ stroke: '#123456', strokeWidth: 1.5 });
  });
});
