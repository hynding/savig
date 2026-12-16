// Roadmap 18: Asset Warp pins in the store.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject, createSceneObject, createVectorAsset } from '@savig/engine';

const st = () => store.getState();
const obj = () => st().history.present.objects[0];

beforeEach(() => {
  const a = createVectorAsset('rect', { id: 'va', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } });
  st().setProject({ ...createProject(), assets: [a], objects: [{ ...createSceneObject('va', { id: 'o' }), shapeBase: { width: 100, height: 20 } }] });
  st().selectObjects(['o']);
  if (st().autoKey) st().toggleAutoKey();
});

describe('Asset Warp pins', () => {
  it('add, move (static), remove; each one undo step', () => {
    const a = st().addWarpPinAt({ x: 0, y: 10 })!;
    const b = st().addWarpPinAt({ x: 100, y: 10 })!;
    expect(obj().pinWarp!.pins.map((p) => p.id)).toEqual([a, b]);
    const asset = st().history.present.assets[0];
    expect(asset.kind === 'vector' && asset.shapeType).toBe('path');
    st().moveWarpPinTo(b, { x: 100, y: 50 });
    expect(obj().pinWarp!.pins[1].at).toEqual({ x: 100, y: 50 });
    expect(obj().pinWarp!.pins[1].xTrack).toBeUndefined();
    st().undo();
    expect(obj().pinWarp!.pins[1].at).toEqual({ x: 100, y: 10 });
    st().removeWarpPin(a);
    expect(obj().pinWarp!.pins).toHaveLength(1);
  });

  it('with auto-key on, a move keys the pin at the playhead', () => {
    const a = st().addWarpPinAt({ x: 0, y: 10 })!;
    st().toggleAutoKey();
    st().seek(1);
    st().moveWarpPinTo(a, { x: 20, y: 10 });
    const pin = obj().pinWarp!.pins[0];
    expect(pin.xTrack?.map((k) => k.time)).toEqual([1]);
    expect(pin.xTrack?.[0].value).toBe(20);
  });

  it('refuses a skinned drawing with a toast', () => {
    st().setProject({ ...st().history.present, objects: [{ ...obj(), skin: { bones: [], binds: [], weights: [] } }] });
    st().selectObjects(['o']);
    expect(st().addWarpPinAt({ x: 0, y: 0 })).toBeNull();
    expect(st().toasts[0]?.message).toMatch(/bones/);
  });
});
