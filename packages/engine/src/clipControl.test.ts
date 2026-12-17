import { describe, expect, it } from 'vitest';
import {
  clipFinished, clipFrameAt, clipFrameTime, clipInfo, clipLabelTime, clipLabels, clipTimeAt, fitClipTime,
} from './clipControl';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset } from './project';
import { flattenInstances } from './symbol';
import type { Project, SceneObject } from './types';

const rect = createVectorAsset('rect');

/** A 2 s symbol whose inner rect moves x 0 -> 200, with a frame layer labelled "walk" at 1 s. */
function clipProject(timing?: SceneObject['symbolTime']): Project {
  const inner = createSceneObject(rect.id, { id: 'r', tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 200, easing: 'linear' }] } });
  const layer = createSceneObject(rect.id, {
    id: 'layer', isGroup: true,
    frames: { keys: [{ id: 'k1', time: 0 }, { id: 'k2', time: 1, label: 'walk' }, { id: 'k3', time: 1.5, label: 'jump' }], end: 2 },
  });
  const sym = createSymbolAsset({ id: 'sym', objects: [inner, layer], duration: 2 });
  const inst = createSceneObject('sym', { id: 'inst', ...(timing ? { symbolTime: timing } : {}) });
  return { ...createProject(), assets: [rect, sym], objects: [inst] };
}

describe('clip control helpers', () => {
  it('reads a symbol instance’s duration, speed and loop mode', () => {
    const p = clipProject();
    expect(clipInfo(p.objects[0], p)).toEqual({ duration: 2, speed: 1, loop: true });
    const once = clipProject({ startOffset: 0, loop: false, speed: 2 });
    expect(clipInfo(once.objects[0], once)).toEqual({ duration: 2, speed: 2, loop: false });
    expect(clipInfo(createSceneObject(rect.id), p)).toBeNull();
  });

  it('advances a playing clip on the wall clock, wrapping or holding', () => {
    const loop = { duration: 2, speed: 1, loop: true };
    expect(clipTimeAt({ playing: true, base: 0.5, at: 10 }, loop, 11)).toBeCloseTo(1.5);
    expect(clipTimeAt({ playing: true, base: 0.5, at: 10 }, loop, 12)).toBeCloseTo(0.5);
    expect(clipTimeAt({ playing: false, base: 0.5, at: 10 }, loop, 99)).toBeCloseTo(0.5);
    const once = { duration: 2, speed: 2, loop: false };
    expect(clipTimeAt({ playing: true, base: 0, at: 0 }, once, 5)).toBe(2);
    expect(clipFinished({ playing: true, base: 0, at: 0 }, once, 0.5)).toBe(false);
    expect(clipFinished({ playing: true, base: 0, at: 0 }, once, 1)).toBe(true);
    expect(clipFinished({ playing: true, base: 0, at: 0 }, loop, 100)).toBe(false);
    expect(fitClipTime(-1, loop)).toBe(0);
    expect(fitClipTime(5, { duration: 0, speed: 1, loop: true })).toBe(0);
  });

  it('maps 1-based frames to times and back', () => {
    expect(clipFrameTime(1, 30)).toBe(0);
    expect(clipFrameTime(31, 30)).toBe(1);
    expect(clipFrameTime(0, 30)).toBe(0);
    expect(clipFrameTime(2.9, 10)).toBeCloseTo(0.1);
    expect(clipFrameAt(0, 30)).toBe(1);
    expect(clipFrameAt(1, 30)).toBe(31);
    expect(clipFrameAt(clipFrameTime(17, 24), 24)).toBe(17);
  });

  it('finds frame labels inside the symbol', () => {
    const p = clipProject();
    const sym = p.assets.find((a) => a.id === 'sym');
    if (sym?.kind !== 'symbol') throw new Error('no symbol');
    expect(clipLabelTime(sym, 'walk')).toBe(1);
    expect(clipLabelTime(sym, 'Walk')).toBeUndefined();
    expect(clipLabels(sym)).toEqual(['walk', 'jump']);
  });

  it('clipTimes replace the authored remap in flattenInstances; unlisted instances are unchanged', () => {
    const p = clipProject();
    const x = (opts?: { clipTimes: Map<string, number> }) => {
      const leaf = flattenInstances(p, 0.5, opts).find((l) => l.renderId === 'inst/r');
      return leaf?.localTime;
    };
    expect(x()).toBe(0.5);
    expect(x({ clipTimes: new Map([['inst', 1.75]]) })).toBe(1.75);
    expect(x({ clipTimes: new Map([['other', 1.75]]) })).toBe(0.5);
  });
});
