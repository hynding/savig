// Layer opacity (roadmap 18): a group's opacity reaches every leaf below it, like an instance's.
import { describe, expect, it } from 'vitest';
import { groupOpacityFactor } from './groupTransform';
import { createGroupObject, createProject, createSceneObject, createSymbolAsset } from './project';
import { flattenInstances } from './symbol';
import type { Project, SceneObject } from './types';

const group = (id: string, extra: Partial<SceneObject> = {}): SceneObject => ({
  ...createGroupObject({ id, name: id, anchorX: 0, anchorY: 0, zOrder: 0 }),
  ...extra,
});
const leaf = (id: string, parentId?: string, extra: Partial<SceneObject> = {}) =>
  createSceneObject('a', { id, ...(parentId ? { parentId } : {}), ...extra });

function project(objects: SceneObject[], assets: Project['assets'] = []): Project {
  return { ...createProject(), objects, assets };
}
const factorOf = (p: Project, t: number, renderId: string) => flattenInstances(p, t).find((l) => l.renderId === renderId)!.opacityFactor;

describe('layer opacity', () => {
  it('is exactly 1 under opaque groups (parity)', () => {
    const objs = [group('g'), leaf('x', 'g'), leaf('y')];
    expect(groupOpacityFactor(objs, objs[1], 0)).toBe(1);
    expect(factorOf(project(objs), 0, 'x')).toBe(1);
    expect(factorOf(project(objs), 0, 'y')).toBe(1);
  });

  it('multiplies nested groups and their keys', () => {
    const outer = group('o', { base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 0.5 } });
    const inner = group('i', {
      parentId: 'o',
      tracks: { opacity: [{ time: 0, value: 1, easing: 'linear' }, { time: 1, value: 0, easing: 'linear' }] },
    });
    const objs = [outer, inner, leaf('x', 'i'), leaf('y', 'o'), leaf('z')];
    const p = project(objs);
    expect(factorOf(p, 0.5, 'x')).toBeCloseTo(0.25, 9);
    expect(factorOf(p, 0.5, 'y')).toBeCloseTo(0.5, 9);
    expect(factorOf(p, 0.5, 'z')).toBe(1);
  });

  it('reaches into a symbol instance placed in the group', () => {
    const sym = createSymbolAsset({ id: 's', objects: [leaf('in')] });
    const g = group('g', { base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 0.4 } });
    const inst = createSceneObject('s', { id: 'inst', parentId: 'g', base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 0.5 } });
    const p = project([g, inst], [sym]);
    expect(factorOf(p, 0, 'inst/in')).toBeCloseTo(0.2, 9);
  });

  it('clamps out-of-range values', () => {
    const g = group('g', { base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 3 } });
    expect(groupOpacityFactor([g, leaf('x', 'g')], leaf('x', 'g'), 0)).toBe(1);
  });
});
