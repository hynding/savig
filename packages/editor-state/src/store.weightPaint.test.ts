// Roadmap 18: painted weights in the store.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject, createSceneObject, createVectorAsset } from '@savig/engine';

const st = () => store.getState();
const path = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 10, y: 0 } }] };

beforeEach(() => {
  const a = createVectorAsset('path', { id: 'va', path });
  const o = { ...createSceneObject('va', { id: 'o' }), skin: { bones: ['b1', 'b2'], binds: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]] as never, weights: [[1, 0], [0, 1]] } };
  st().setProject({ ...createProject(), assets: [a], objects: [o] });
  st().selectObjects(['o']);
  st().setWeightPaint(null);
});

describe('weight brush', () => {
  it('opens on the first bone with defaults and clamps edits', () => {
    st().setWeightPaint({});
    expect(st().weightPaint).toEqual({ boneId: 'b1', radius: 30, strength: 0.5, mode: 'add' });
    st().setWeightPaint({ boneId: 'nope', radius: 9999, strength: 0 });
    expect(st().weightPaint).toMatchObject({ boneId: 'b1', radius: 500, strength: 0.01 });
  });
  it('setSkinWeights commits valid weights in one step and refuses bad ones', () => {
    st().setSkinWeights('o', [[0.5, 0.5], [0, 1]]);
    expect(st().history.present.objects[0].skin!.weights[0]).toEqual([0.5, 0.5]);
    st().setSkinWeights('o', [[0.5, 0.2], [0, 1]]);
    expect(st().toasts[0]?.message).toMatch(/sums to/);
    st().undo();
    expect(st().history.present.objects[0].skin!.weights[0]).toEqual([1, 0]);
  });
  it('refuses a drawing without a skin', () => {
    st().setProject({ ...st().history.present, objects: [{ ...st().history.present.objects[0], skin: undefined }] });
    st().selectObjects(['o']);
    st().setWeightPaint({});
    expect(st().weightPaint).toBeNull();
  });
});
