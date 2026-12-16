import { describe, it, expect } from 'vitest';
import { addWarpPin, mlsRigidMap, moveWarpPin, pinAt, pinWarpBlocker, pinWarpKeyTimes, removeWarpPin, warpedPath } from './pinWarp';
import { createSceneObject, createVectorAsset } from './project';
import type { Asset, SceneObject } from './types';

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('mlsRigidMap', () => {
  it('no pins is identity; one pin translates', () => {
    close(mlsRigidMap([], [])({ x: 3, y: 4 }), { x: 3, y: 4 });
    close(mlsRigidMap([{ x: 0, y: 0 }], [{ x: 5, y: -2 }])({ x: 3, y: 4 }), { x: 8, y: 2 });
  });
  it('pins moved rigidly move everything rigidly', () => {
    const p = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    const rot = (v: { x: number; y: number }) => ({ x: -v.y + 7, y: v.x - 3 }); // 90° + shift
    const f = mlsRigidMap(p, p.map(rot));
    for (const v of [{ x: 5, y: 5 }, { x: -4, y: 2 }, { x: 20, y: 13 }]) close(f(v), rot(v));
  });
  it('a pin spot maps exactly onto the pin', () => {
    close(mlsRigidMap([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 0 }, { x: 10, y: 6 }])({ x: 10, y: 0 }), { x: 10, y: 6 });
  });
});

function setup(): { objects: SceneObject[]; assets: Asset[] } {
  const a = createVectorAsset('rect', { id: 'va', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } });
  const o: SceneObject = { ...createSceneObject('va', { id: 'o' }), shapeBase: { width: 100, height: 20 } };
  return { objects: [o], assets: [a] };
}

describe('pins on a drawing', () => {
  it('the first pin turns a rect into a dense path; moving a pin bends it', () => {
    let s = setup();
    const r1 = addWarpPin(s.objects, s.assets, 'o', { x: 0, y: 10 }, { id: 'p1' });
    if ('error' in r1) throw new Error(r1.error);
    s = r1;
    const asset = s.assets[0];
    expect(asset.kind === 'vector' && asset.shapeType).toBe('path');
    expect(asset.kind === 'vector' && asset.path!.nodes.length).toBeGreaterThan(8);
    const r2 = addWarpPin(s.objects, s.assets, 'o', { x: 100, y: 10 }, { id: 'p2' });
    if ('error' in r2) throw new Error(r2.error);
    let o = r2.objects[0];
    const path = r2.assets[0].kind === 'vector' ? r2.assets[0].path! : null!;
    expect(warpedPath(o, path, 0)).toBe(path); // nothing moved yet
    o = moveWarpPin(o, 'p2', { x: 100, y: 60 });
    const bent = warpedPath(o, path, 0);
    const right = bent.nodes.filter((_n, i) => path.nodes[i].anchor.x === 100);
    expect(Math.min(...right.map((n) => n.anchor.y))).toBeGreaterThan(30);
    const left = bent.nodes.filter((_n, i) => path.nodes[i].anchor.x === 0);
    for (const n of left) expect(Math.abs(n.anchor.x)).toBeLessThan(15);
  });

  it('keyed pins animate; removing the last pin removes the warp', () => {
    const s = setup();
    const r = addWarpPin(s.objects, s.assets, 'o', { x: 0, y: 0 }, { id: 'p' });
    if ('error' in r) throw new Error(r.error);
    let o = moveWarpPin(r.objects[0], 'p', { x: 0, y: 0 }, 0);
    o = moveWarpPin(o, 'p', { x: 10, y: 0 }, 1);
    close(pinAt(o.pinWarp!.pins[0], 0.5), { x: 5, y: 0 });
    expect(pinWarpKeyTimes(o.pinWarp)).toEqual([0, 1]);
    expect(removeWarpPin(o, 'p').pinWarp).toBeUndefined();
    expect(() => moveWarpPin(o, 'zz', { x: 0, y: 0 })).toThrow(/no pin/);
  });

  it('a pin added to a bent drawing lands without jumping it', () => {
    const s = setup();
    const r = addWarpPin(s.objects, s.assets, 'o', { x: 0, y: 0 }, { id: 'a' });
    if ('error' in r) throw new Error(r.error);
    const moved = moveWarpPin(r.objects[0], 'a', { x: 30, y: 0 });
    const path = r.assets[0].kind === 'vector' ? r.assets[0].path! : null!;
    const before = warpedPath(moved, path, 0);
    const r2 = addWarpPin([moved], r.assets, 'o', { x: 80, y: 10 }, { id: 'b' });
    if ('error' in r2) throw new Error(r2.error);
    const after = warpedPath(r2.objects[0], path, 0);
    after.nodes.forEach((n, i) => close(n.anchor, before.nodes[i].anchor));
  });

  it('refuses skinned, locked and non-shape objects', () => {
    const s = setup();
    expect(pinWarpBlocker([{ ...s.objects[0], skin: { bones: [], binds: [], weights: [] } }], s.assets, 'o')).toMatch(/bones/);
    expect(pinWarpBlocker([{ ...s.objects[0], locked: true }], s.assets, 'o')).toMatch(/locked/);
    expect(pinWarpBlocker(s.objects, s.assets, 'nope')).toMatch(/one shape/);
  });
});
