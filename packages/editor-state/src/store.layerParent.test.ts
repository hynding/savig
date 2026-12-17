// Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design): the store's Parent
// picker action, and the edits that must not leave a follower jumping or dangling.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject, mapPoint, worldChain } from '@savig/engine';
import type { SceneObject } from '@savig/engine';
import { selectActiveObjects } from './selectors';

const st = () => store.getState();
const objects = (): SceneObject[] => selectActiveObjects(st());
const byId = (id: string) => objects().find((o) => o.id === id)!;
const rect = (x: number, y = 0) => {
  st().addVectorShape('rect', { x, y, width: 10, height: 10 });
  return st().selectedObjectId!;
};
/** Where the object's own origin lands on the stage. */
const stageAt = (id: string) => {
  const o = byId(id);
  let p = { x: 0, y: 0 };
  for (const l of worldChain(st().history.present, o, o.anchorX * 10, o.anchorY * 10, st().time)) p = mapPoint(l.state, l.ax, l.ay, p.x, p.y);
  return { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 };
};

beforeEach(() => {
  st().setProject(createProject({ fps: 10, duration: 2, durationMode: 'manual' }));
});

describe('setObjectFollow', () => {
  it('links in place, is one undo step, and unlinks in place', () => {
    const arm = rect(100);
    st().selectObject(arm);
    st().setProperties({ rotation: 90 });
    const hand = rect(150, 40);
    const before = stageAt(hand);
    st().setObjectFollow(hand, arm);
    expect(byId(hand).followId).toBe(arm);
    expect(stageAt(hand)).toEqual(before);
    st().undo();
    expect(byId(hand).followId).toBeUndefined();
    st().redo();
    st().setObjectFollow(hand, null);
    expect(byId(hand).followId).toBeUndefined();
    expect(stageAt(hand)).toEqual(before);
  });

  it('refuses a loop with a toast', () => {
    const a = rect(0);
    const b = rect(50);
    st().setObjectFollow(b, a);
    st().setObjectFollow(a, b);
    expect(byId(a).followId).toBeUndefined();
    expect(st().toasts.at(-1)?.message).toMatch(/already follows/);
  });

  it('a follower moves with its parent', () => {
    const arm = rect(0);
    const hand = rect(50);
    st().setObjectFollow(hand, arm);
    st().selectObject(arm);
    st().nudgeSelected(10, 0);
    expect(stageAt(hand).x).toBeCloseTo(60);
  });

  it('nudging a follower under a turned parent moves it on screen the way asked', () => {
    const arm = rect(100);
    st().selectObject(arm);
    st().setProperties({ rotation: 90 });
    const hand = rect(150, 40);
    st().setObjectFollow(hand, arm);
    const before = stageAt(hand);
    st().selectObject(hand);
    st().nudgeSelected(10, 0);
    expect(stageAt(hand).x).toBeCloseTo(before.x + 10);
    expect(stageAt(hand).y).toBeCloseTo(before.y);
  });

  it('moving parent and follower together moves the follower once', () => {
    const arm = rect(0);
    const hand = rect(50);
    st().setObjectFollow(hand, arm);
    st().selectObjects([arm, hand]);
    st().nudgeSelected(10, 0);
    expect(stageAt(hand).x).toBeCloseTo(60);
  });
});

describe('edits around followers', () => {
  it('deleting the parent keeps the follower where it is', () => {
    const arm = rect(100);
    st().selectObject(arm);
    st().setProperties({ rotation: 45 });
    const hand = rect(150, 40);
    st().setObjectFollow(hand, arm);
    const before = stageAt(hand);
    st().selectObject(arm);
    st().deleteSelectedObject();
    expect(byId(hand).followId).toBeUndefined();
    expect(stageAt(hand)).toEqual(before);
  });

  it('grouping a follower stops it following, in place', () => {
    const arm = rect(100);
    st().selectObject(arm);
    st().setProperties({ rotation: 30 });
    const hand = rect(150, 40);
    const other = rect(0);
    st().setObjectFollow(hand, arm);
    const before = stageAt(hand);
    st().selectObjects([hand, other]);
    st().groupSelected();
    expect(byId(hand).followId).toBeUndefined();
    expect(byId(hand).parentId).toBeDefined();
    expect(stageAt(hand)).toEqual(before);
  });

  it('duplicating parent and follower together relinks the copy', () => {
    const arm = rect(0);
    const hand = rect(50);
    st().setObjectFollow(hand, arm);
    st().selectObjects([arm, hand]);
    st().duplicateSelected();
    const copies = st().selectedObjectIds.map(byId);
    const armCopy = copies.find((o) => !o.followId)!;
    const handCopy = copies.find((o) => o.followId)!;
    expect(handCopy.followId).toBe(armCopy.id);
  });

  it('making a symbol of the follower alone unlinks it in place', () => {
    const arm = rect(100);
    st().selectObject(arm);
    st().setProperties({ rotation: 30 });
    const hand = rect(150, 40);
    st().setObjectFollow(hand, arm);
    st().selectObject(hand);
    st().createSymbol();
    const sym = st().history.present.assets.find((a) => a.kind === 'symbol');
    expect(sym && sym.kind === 'symbol' && sym.objects[0].followId).toBeFalsy();
  });
});
