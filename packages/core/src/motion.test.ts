import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject } from '@savig/engine';
import { copyMotion, pasteMotion, transferMotion } from './motion';

const project = () => ({
  ...createProject(),
  objects: [
    createSceneObject('x', { id: 'a', tracks: { x: [{ time: 0.5, value: 0, easing: 'linear' }, { time: 1.5, value: 100, easing: 'linear' }] } }),
    createSceneObject('x', { id: 'b', base: { x: 300, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 } }),
  ],
});

describe('copyMotion / pasteMotion', () => {
  it('moves a motion clip relative to the target', () => {
    const p = project();
    const clip = copyMotion(p, 'a');
    expect(clip.duration).toBe(1);
    const out = pasteMotion(p, clip, ['b'], { start: 1 });
    expect(out.objects[1].tracks.x!.map((k) => [k.time, k.value])).toEqual([[1, 300], [2, 400]]);
    expect(transferMotion(p, 'a', ['b'], { start: 1 })).toEqual(out);
  });

  it('rejects unknown objects and parts', () => {
    const p = project();
    expect(() => copyMotion(p, 'zz')).toThrow(/no object/);
    expect(() => pasteMotion(p, copyMotion(p, 'a'), ['b'], { parts: ['wobble' as never] })).toThrow(/unknown motion part/);
  });
});
