import { describe, it, expect } from 'vitest';
import { createProject, createSceneObject } from '@savig/engine';
import type { Project } from '@savig/engine';
import { sanitizePinWarp } from './sanitizePinWarp';

const withWarp = (pinWarp: unknown): Project => ({ ...createProject(), objects: [{ ...createSceneObject('a', { id: 'o' }), pinWarp: pinWarp as never }] });
const warpOf = (p: Project) => p.objects[0].pinWarp;

describe('sanitizePinWarp', () => {
  it('keeps a good warp unchanged', () => {
    const p = withWarp({ pins: [{ id: 'a', rest: { x: 0, y: 0 }, at: { x: 1, y: 2 }, xTrack: [{ time: 0, value: 0, easing: 'linear' }] }] });
    expect(sanitizePinWarp(p)).toBe(p);
  });
  it('drops bad pins, duplicate ids and bad keys; an empty warp goes', () => {
    const out = warpOf(sanitizePinWarp(withWarp({
      pins: [
        { id: 'a', rest: { x: 0, y: 0 }, at: { x: 1, y: 1 }, yTrack: [{ time: 1, value: 2, easing: 'linear' }, { time: 'x', value: 1, easing: 'linear' }], evil: 1 },
        { id: 'a', rest: { x: 0, y: 0 }, at: { x: 1, y: 1 } },
        { id: 'b', rest: { x: Number.NaN, y: 0 }, at: { x: 1, y: 1 } },
      ],
    })));
    expect(out).toEqual({ pins: [{ id: 'a', rest: { x: 0, y: 0 }, at: { x: 1, y: 1 }, yTrack: [{ time: 1, value: 2, easing: 'linear' }] }] });
    expect(warpOf(sanitizePinWarp(withWarp('nope')))).toBeUndefined();
    expect(warpOf(sanitizePinWarp(withWarp({ pins: [] })))).toBeUndefined();
  });
});
