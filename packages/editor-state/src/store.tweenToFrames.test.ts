// Roadmap 18: Convert tween to frame-by-frame, the store verb.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject, exposedFrameKeyId, sampleObject } from '@savig/engine';
import type { SceneObject } from '@savig/engine';
import { selectActiveObjects } from './selectors';

const FPS = 10;
const st = () => store.getState();
const objects = (): SceneObject[] => selectActiveObjects(st());

beforeEach(() => {
  store.getState().setProject(createProject({ fps: FPS, duration: 2, durationMode: 'manual' }));
});

function tweenedRect(): string {
  st().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
  const id = st().selectedObjectId!;
  const o = objects().find((x) => x.id === id)!;
  st().commit({
    ...st().history.present,
    objects: st().history.present.objects.map((x) =>
      x.id === id ? { ...o, tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 100, easing: 'linear' }] } } : x,
    ),
  });
  return id;
}

describe('convertTweenToFrames', () => {
  it('turns the selected tween into a selected frame layer in one undo step', () => {
    const id = tweenedRect();
    const before = objects().find((o) => o.id === id)!;
    const undoDepth = st().history.past.length;
    st().convertTweenToFrames();
    const layer = objects().find((o) => o.frames)!;
    expect(layer).toBeDefined();
    expect(layer.frames!.keys).toHaveLength(11);
    expect(st().selectedObjectIds).toEqual([layer.id]);
    expect(st().history.past.length).toBe(undoDepth + 1);
    const at = (t: number) => objects().find((o) => o.parentId === layer.id && o.frameKeyId === exposedFrameKeyId(layer.frames!, t))!;
    expect(at(0.55).base.x).toBeCloseTo(sampleObject(before, 0.5).x, 9);
    st().undo();
    expect(objects().find((o) => o.id === id)).toBeDefined();
    expect(objects().some((o) => o.frames)).toBe(false);
  });

  it('on twos halves the keys', () => {
    tweenedRect();
    st().convertTweenToFrames(2);
    expect(objects().find((o) => o.frames)!.frames!.keys).toHaveLength(6);
  });

  it('explains why a still object is refused and commits nothing', () => {
    st().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const before = st().history.present;
    st().convertTweenToFrames();
    expect(st().history.present).toBe(before);
    expect(st().toasts[0]?.message).toMatch(/isn't animated/);
  });
});
