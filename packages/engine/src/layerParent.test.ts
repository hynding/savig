import { describe, it, expect } from 'vitest';
import { ancestorLinks, followsInChain, groupTransformPrefix, mapPoint, stageDeltaToParentSpace, transformParentOf, worldChain } from './groupTransform';
import { followCandidates, followerTreeIds, followRefusal, releaseFollows, setFollow, unfollow, unfollowAcross } from './layerParent';
import { createGroupObject, createProject, createSceneObject } from './project';
import type { SceneObject, Transform2D } from './types';

const T = (x: number, y: number, extra: Partial<Transform2D> = {}): Transform2D => ({ x, y, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, ...extra });

/** Where the object's own origin (0,0) lands on the stage at `time`. */
function stagePoint(objects: SceneObject[], id: string, time = 0) {
  const o = objects.find((x) => x.id === id)!;
  const chain = worldChain({ ...createProject(), objects }, o, o.anchorX, o.anchorY, time);
  let p = { x: 0, y: 0 };
  for (const l of chain) p = mapPoint(l.state, l.ax, l.ay, p.x, p.y);
  return { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 };
}

describe('layer parenting chain', () => {
  const parent = createSceneObject('a', { id: 'p', base: T(100, 0, { rotation: 90 }) });
  const child = createSceneObject('a', { id: 'c', base: T(10, 0), followId: 'p' });

  it('puts the followed object in the transform chain', () => {
    expect(transformParentOf([parent, child], child)?.id).toBe('p');
    expect(followsInChain([parent, child], child)).toBe(true);
    expect(followsInChain([parent, child], parent)).toBe(false);
    expect(groupTransformPrefix([parent, child], child, 0).startsWith('translate(100, 0) rotate(90')).toBe(true);
  });

  it('ignores a follow on a grouped object, a missing target and itself', () => {
    const g = createGroupObject({ id: 'g', anchorX: 0, anchorY: 0, zOrder: 0 });
    const grouped = { ...child, parentId: 'g' };
    expect(transformParentOf([g, parent, grouped], grouped)?.id).toBe('g');
    expect(transformParentOf([child], child)).toBeNull();
    const self = { ...child, followId: 'c' };
    expect(transformParentOf([self], self)).toBeNull();
  });

  it('survives a loop', () => {
    const a = createSceneObject('a', { id: 'a', followId: 'b' });
    const b = createSceneObject('a', { id: 'b', followId: 'a' });
    expect(ancestorLinks([a, b], a, 0)).toHaveLength(1);
    expect(groupTransformPrefix([a, b], a, 0).match(/translate/g)).toHaveLength(3); // one link: b
  });

  it('follows a parent that is animated', () => {
    const moving = createSceneObject('a', {
      id: 'p',
      tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 50, easing: 'linear' }] },
    });
    expect(stagePoint([moving, child], 'c', 0)).toEqual({ x: 10, y: 0 });
    expect(stagePoint([moving, child], 'c', 1)).toEqual({ x: 60, y: 0 });
  });

  it('chains followers and follows grouped targets', () => {
    const g = createGroupObject({ id: 'g', anchorX: 0, anchorY: 0, zOrder: 0 });
    g.base = T(0, 500);
    const inGroup = createSceneObject('a', { id: 'p', parentId: 'g', base: T(100, 0) });
    const grand = createSceneObject('a', { id: 'gc', base: T(1, 1), followId: 'c' });
    expect(stagePoint([g, inGroup, child, grand], 'gc')).toEqual({ x: 111, y: 501 });
    expect(followerTreeIds([g, inGroup, child, grand], 'p')).toEqual(new Set(['c', 'gc']));
    expect(followerTreeIds([g, inGroup, child, grand], 'g')).toEqual(new Set(['c', 'gc']));
  });

  it('turns a stage move into the parent space', () => {
    const links = ancestorLinks([parent, child], child, 0);
    const d = stageDeltaToParentSpace(links, 0, 10); // down on stage = +x under a 90° parent
    expect(d.x).toBeCloseTo(10);
    expect(d.y).toBeCloseTo(0);
  });
});

describe('setFollow', () => {
  const parent = createSceneObject('a', { id: 'p', base: T(100, 50, { rotation: 90, scaleX: 2, scaleY: 2 }) });
  const free = createSceneObject('a', { id: 'c', base: T(130, 70, { rotation: 10 }) });

  it('links without moving on screen and unlinks the same way', () => {
    const before = stagePoint([parent, free], 'c');
    const linked = setFollow([parent, free], 'c', 'p', 0)!;
    const c = linked.find((o) => o.id === 'c')!;
    expect(c.followId).toBe('p');
    expect(c.base.rotation).toBeCloseTo(-80);
    expect(c.base.scaleX).toBeCloseTo(0.5);
    expect(stagePoint(linked, 'c')).toEqual(before);
    const unlinked = setFollow(linked, 'c', null, 0)!;
    const u = unlinked.find((o) => o.id === 'c')!;
    expect(u.followId).toBeUndefined();
    expect(u.base.x).toBeCloseTo(130);
    expect(u.base.y).toBeCloseTo(70);
    expect(u.base.rotation).toBeCloseTo(10);
  });

  it('converts keyframes too', () => {
    const keyed = { ...free, tracks: { x: [{ time: 0, value: 130, easing: 'linear' as const }, { time: 1, value: 230, easing: 'linear' as const }] } };
    const linked = setFollow([parent, keyed], 'c', 'p', 0)!;
    expect(stagePoint(linked, 'c', 0)).toEqual(stagePoint([parent, keyed], 'c', 0));
    expect(stagePoint(linked, 'c', 1)).toEqual(stagePoint([parent, keyed], 'c', 1));
  });

  it('refuses loops, grouped objects and itself', () => {
    const linked = setFollow([parent, free], 'c', 'p', 0)!;
    expect(followRefusal(linked, 'p', 'c')).toBe('loop');
    expect(setFollow(linked, 'p', 'c', 0)).toBeNull();
    expect(followRefusal(linked, 'c', 'c')).toBe('self');
    expect(followRefusal([parent, { ...free, parentId: 'g' }], 'c', 'p')).toBe('grouped');
    expect(followRefusal(linked, 'c', 'zz')).toBe('missing');
    expect(followCandidates(linked, 'p').map((o) => o.id)).toEqual([]);
    expect(followCandidates(linked, 'c').map((o) => o.id)).toEqual(['p']);
  });

  it('returns null when nothing changes', () => {
    expect(setFollow([parent, free], 'c', null, 0)).toBeNull();
  });
});

describe('releasing follows', () => {
  const parent = createSceneObject('a', { id: 'p', base: T(100, 0, { rotation: 90 }) });
  const child = createSceneObject('a', { id: 'c', base: T(10, 0), followId: 'p' });

  it('releaseFollows unlinks followers of removed objects in place', () => {
    const out = releaseFollows([parent, child], ['p'], 0);
    const c = out.find((o) => o.id === 'c')!;
    expect(c.followId).toBeUndefined();
    expect(stagePoint(out, 'c')).toEqual({ x: 100, y: 10 });
    const same = [parent];
    expect(releaseFollows(same, ['p'], 0)).toBe(same);
  });

  it('unfollow and unfollowAcross', () => {
    expect(unfollow([parent, child], ['c'], 0).find((o) => o.id === 'c')!.followId).toBeUndefined();
    const both = [parent, child];
    expect(unfollowAcross(both, new Set(['p', 'c']), 0)).toBe(both);
    expect(unfollowAcross(both, new Set(['c']), 0).find((o) => o.id === 'c')!.followId).toBeUndefined();
  });
});
