import { describe, expect, it } from 'vitest';
import { copyMotionClip, clipHasPart, pasteMotionClip } from './motionClip';
import { createSceneObject } from './project';
import type { SceneObject, Transform2D } from './types';

const obj = (over: Partial<SceneObject> & { pose?: Partial<Transform2D> } = {}): SceneObject => {
  const { pose, ...rest } = over;
  const o = createSceneObject('x', { id: 'a', name: 'A', ...rest });
  return { ...o, base: { ...o.base, ...pose } };
};

const src = obj({
  pose: { x: 10 },
  tracks: {
    x: [{ time: 1, value: 10, easing: 'easeOut' }, { time: 2, value: 110, easing: 'linear' }],
    rotation: [{ time: 1, value: 0, easing: 'linear', rotationMode: 'raw' }, { time: 2, value: 360, easing: 'linear', rotationMode: 'raw' }],
    scaleX: [{ time: 1, value: 2, easing: 'linear' }, { time: 1.5, value: 4, easing: 'linear' }],
  },
  filters: [{ id: 'f1', kind: 'blur', params: { stdDeviation: 2 } } as never],
  filterTracks: { 'f1.stdDeviation': [{ time: 1, value: 0, easing: 'linear' }, { time: 2, value: 8, easing: 'linear' }] },
  blendMode: 'multiply',
});

describe('motion clips', () => {
  it('copies relative keys over the key window', () => {
    const clip = copyMotionClip(src, 0);
    expect(clip.duration).toBe(1);
    expect(clip.tracks.x).toEqual({ mode: 'offset', keys: [{ dt: 0, v: 0, easing: 'easeOut' }, { dt: 1, v: 100, easing: 'linear' }] });
    expect(clip.tracks.scaleX!.mode).toBe('factor');
    expect(clip.tracks.scaleX!.keys[1].v).toBe(2);
    expect(clip.filterTracks!['f1.stdDeviation'][1].time).toBe(1);
    expect(clipHasPart(clip, 'filters')).toBe(true);
    expect(clipHasPart(clip, 'opacity')).toBe(false);
  });

  it('pastes the motion relative to the target pose from the start time', () => {
    const clip = copyMotionClip(src, 0);
    const out = pasteMotionClip(obj({ pose: { x: 300, scaleX: 0.5 } }), clip, { start: 3, fps: 30 });
    expect(out.tracks.x).toEqual([{ time: 3, value: 300, easing: 'easeOut' }, { time: 4, value: 400, easing: 'linear' }]);
    expect(out.tracks.scaleX!.map((k) => k.value)).toEqual([0.5, 1]);
    expect(out.tracks.rotation![1]).toMatchObject({ value: 360, rotationMode: 'raw' });
    expect(out.filters).toEqual(src.filters);
    expect(out.filterTracks!['f1.stdDeviation'].map((k) => k.time)).toEqual([3, 4]);
    expect(out.blendMode).toBe('multiply');
  });

  it('pastes only the chosen parts, and default eases without "eases"', () => {
    const clip = copyMotionClip(src, 0);
    const target = obj({ blendMode: 'screen', tracks: { x: [{ time: 0, value: 5, easing: 'linear' }, { time: 3.5, value: 9, easing: 'linear' }, { time: 9, value: 1, easing: 'linear' }] } });
    const out = pasteMotionClip(target, clip, { start: 3, fps: 30, parts: ['position'] });
    expect(out.tracks.x!.map((k) => k.time)).toEqual([0, 3, 4, 9]);
    expect(out.tracks.x!.filter((k) => k.time === 3 || k.time === 4).every((k) => k.easing === 'easeInOut')).toBe(true);
    expect(out.tracks.rotation).toBeUndefined();
    expect(out.filters).toBeUndefined();
    expect(out.blendMode).toBe('screen');
  });

  it('Paste Properties sets static values when the source has no keys', () => {
    const still = obj({ pose: { x: 50, opacity: 0.4 } });
    const clip = copyMotionClip(still, 2);
    expect(clip.duration).toBe(0);
    const out = pasteMotionClip(obj({ blendMode: 'screen', tracks: { opacity: [{ time: 0, value: 1, easing: 'linear' }] } }), clip, { start: 1, fps: 30, parts: ['position', 'opacity', 'blend'], staticValues: true });
    expect(out.base.x).toBe(50);
    expect(out.tracks.opacity!.find((k) => k.time === 1)!.value).toBe(0.4);
    expect(out.blendMode).toBeUndefined();
  });
});
