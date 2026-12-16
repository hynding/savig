import { describe, expect, it } from 'vitest';
import { convertTweenToFrames, freezeObjectAt, tweenToFramesBlocker } from './frameByFrame';
import { exposedFrameKeyId } from './frameLayer';
import { createGroupObject, createSceneObject, createSymbolAsset, createVectorAsset } from './project';
import { sampleObject } from './sample';
import { sampleFilters } from './filters';
import type { Asset, SceneObject, VectorAsset } from './types';

let n = 0;
const ids = () => `id${++n}`;
const style = { fill: '#ff0000', stroke: 'none', strokeWidth: 0 };
const rect = createVectorAsset('rect', { id: 'ra', style });

function mover(extra: Partial<SceneObject> = {}): SceneObject {
  return createSceneObject('ra', {
    id: 'm',
    name: 'Ball',
    zOrder: 3,
    anchorMode: 'fraction',
    shapeBase: { width: 10, height: 10 },
    base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
    tracks: {
      x: [
        { time: 0.5, value: 0, easing: 'linear' },
        { time: 1, value: 120, easing: 'easeIn' },
      ],
      width: [
        { time: 0.5, value: 10, easing: 'linear' },
        { time: 1, value: 40, easing: 'linear' },
      ],
    },
    ...extra,
  });
}

/** The drawing a frame layer exposes at `t`. */
function exposed(objects: SceneObject[], layerId: string, t: number): SceneObject {
  const layer = objects.find((o) => o.id === layerId)!;
  const keyId = exposedFrameKeyId(layer.frames!, t);
  return objects.find((o) => o.parentId === layerId && o.frameKeyId === keyId)!;
}

describe('convertTweenToFrames', () => {
  it('replaces the object with a frame layer holding one static drawing per frame', () => {
    const res = convertTweenToFrames([mover()], [rect], 'm', { fps: 10, duration: 2, newId: ids });
    if (!res.ok) throw new Error(res.reason);
    const layer = res.objects.find((o) => o.id === res.layerId)!;
    expect(layer.name).toBe('Ball');
    expect(layer.zOrder).toBe(3);
    // Frames 0.5 .. 1.0 at 10 fps = 6 keys; the first one starts at 0 and holds the opening pose.
    expect(layer.frames!.keys.map((k) => k.time)).toEqual([0, 0.6, 0.7, 0.8, 0.9, 1]);
    expect(layer.frames!.end).toBe(2);
    expect(res.keyCount).toBe(6);
    const drawings = res.objects.filter((o) => o.parentId === res.layerId);
    expect(drawings).toHaveLength(6);
    for (const d of drawings) {
      expect(d.tracks).toEqual({});
    }
    expect(res.objects.some((o) => o.id === 'm')).toBe(false);
  });

  it('every drawing looks exactly like the tween did at its frame', () => {
    const src = mover();
    const res = convertTweenToFrames([src], [rect], 'm', { fps: 10, duration: 2, newId: ids });
    if (!res.ok) throw new Error(res.reason);
    for (const t of [0, 0.3, 0.6, 0.8, 1, 1.5]) {
      const d = exposed(res.objects, res.layerId, t);
      const frameTime = Math.max(0.5, Math.min(1, Math.floor(t * 10 + 1e-9) / 10));
      const want = sampleObject(src, frameTime);
      const got = sampleObject(d, t);
      expect(got.x).toBeCloseTo(want.x, 9);
      expect(got.geometry).toEqual(want.geometry);
    }
  });

  it('on twos keeps one key per two frames and still ends on the last pose', () => {
    const res = convertTweenToFrames([mover()], [rect], 'm', { fps: 10, every: 2, duration: 2, newId: ids });
    if (!res.ok) throw new Error(res.reason);
    const layer = res.objects.find((o) => o.id === res.layerId)!;
    expect(layer.frames!.keys.map((k) => k.time)).toEqual([0, 0.7, 0.9, 1]);
  });

  it('freezes colour, morph path and filters into a per-frame asset copy', () => {
    const path = (w: number): VectorAsset['path'] => ({
      closed: true,
      nodes: [
        { anchor: { x: 0, y: 0 } },
        { anchor: { x: w, y: 0 } },
        { anchor: { x: w, y: 10 } },
      ],
    });
    const asset: VectorAsset = { ...createVectorAsset('path', { id: 'pa', style }), path: path(10) };
    const obj = createSceneObject('pa', {
      id: 'p',
      shapeTrack: [
        { time: 0, path: path(10)!, easing: 'linear' },
        { time: 1, path: path(30)!, easing: 'linear' },
      ],
      colorTracks: {
        fill: [
          { time: 0, value: '#000000', easing: 'linear' },
          { time: 1, value: '#ffffff', easing: 'linear' },
        ],
      },
      filters: [{ id: 'f', kind: 'blur', params: { blur: 0 } }],
      filterTracks: { 'f.blur': [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 10, easing: 'linear' }] },
    });
    const frozen = freezeObjectAt(obj, asset, 0.5, { objectId: 'o2', assetId: 'a2' });
    expect(frozen.asset!.id).toBe('a2');
    expect(frozen.object.assetId).toBe('a2');
    expect(frozen.asset!.path!.nodes[1].anchor.x).toBeCloseTo(20, 9);
    expect(frozen.asset!.style.fill).toBe(sampleObject(obj, 0.5).fill);
    expect(frozen.object.shapeTrack).toBeUndefined();
    expect(frozen.object.colorTracks).toBeUndefined();
    expect(frozen.object.filterTracks).toBeUndefined();
    expect(sampleFilters(frozen.object, 0)[0].params.blur).toBeCloseTo(5, 9);
  });

  it('a plain transform tween keeps sharing its asset', () => {
    const frozen = freezeObjectAt(mover(), rect, 0.75, { objectId: 'o', assetId: 'a' });
    expect(frozen.asset).toBeUndefined();
    expect(frozen.object.assetId).toBe('ra');
  });

  it('freezes a symbol instance on the inner frame it showed', () => {
    const inner = createSceneObject('ra', {
      id: 'i',
      tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 10, easing: 'linear' }] },
    });
    const sym = createSymbolAsset({ id: 's', objects: [inner] });
    const inst = createSceneObject('s', { id: 'inst', symbolTime: { startOffset: 0, loop: true, speed: 2 } });
    const assets: Asset[] = [rect, sym];
    expect(tweenToFramesBlocker(inst, assets)).toBeNull();
    const res = convertTweenToFrames([inst], assets, 'inst', { fps: 4, duration: 1, newId: ids });
    if (!res.ok) throw new Error(res.reason);
    const drawings = res.objects.filter((o) => o.parentId === res.layerId);
    // Infinite (self-playing) span: frames 0, .25, .5, .75 across the scene; speed 2 loops a 1 s symbol.
    expect(drawings.map((d) => d.symbolTimeTrack![0].value)).toEqual([0, 0.5, 0, 0.5]);
    expect(drawings.every((d) => d.symbolTime === undefined)).toBe(true);
  });

  it('keeps the place of the object: parent, mask and frame key', () => {
    const g = createGroupObject({ id: 'g', name: 'G', anchorX: 0, anchorY: 0, zOrder: 0 });
    const res = convertTweenToFrames([g, mover({ parentId: 'g', maskedBy: 'mk' })], [rect], 'm', { fps: 10, duration: 1, newId: ids });
    if (!res.ok) throw new Error(res.reason);
    const layer = res.objects.find((o) => o.id === res.layerId)!;
    expect(layer.parentId).toBe('g');
    expect(layer.maskedBy).toBe('mk');
    expect(res.objects.filter((o) => o.parentId === res.layerId).every((d) => d.maskedBy === undefined)).toBe(true);
    expect(res.objects.findIndex((o) => o.id === res.layerId)).toBe(1);
  });

  it('refuses what it cannot convert', () => {
    const still = createSceneObject('ra', { id: 's' });
    expect(convertTweenToFrames([still], [rect], 's', { fps: 10, duration: 1 })).toEqual({ ok: false, reason: 'The object isn\'t animated.' });
    const g = createGroupObject({ id: 'g', name: 'G', anchorX: 0, anchorY: 0, zOrder: 0 });
    expect(tweenToFramesBlocker(g, [rect])).toMatch(/Groups/);
    expect(tweenToFramesBlocker({ ...mover(), isMask: true }, [rect])).toMatch(/mask/);
    expect(convertTweenToFrames([], [rect], 'x', { fps: 10, duration: 1 }).ok).toBe(false);
  });

  it('a wiggle animates the whole timeline', () => {
    const w = createSceneObject('ra', { id: 'w', modifiers: { x: { wiggle: { amplitude: 5, frequency: 2, seed: 1 } } } });
    const res = convertTweenToFrames([w], [rect], 'w', { fps: 5, duration: 1, newId: ids });
    if (!res.ok) throw new Error(res.reason);
    expect(res.keyCount).toBe(5);
    const xs = res.objects.filter((o) => o.parentId === res.layerId).map((d) => d.base.x);
    expect(xs).toEqual([0, 0.2, 0.4, 0.6, 0.8].map((t) => sampleObject(w, t).x));
  });

  it('caps runaway frame counts', () => {
    const res = convertTweenToFrames([mover({ tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1000, value: 1, easing: 'linear' }] } })], [rect], 'm', { fps: 60, duration: 1000 });
    expect(res.ok).toBe(false);
  });
});
