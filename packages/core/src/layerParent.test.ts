import { describe, expect, it } from 'vitest';
import { createGroupObject, createProject, createSceneObject, createVectorAsset } from '@savig/engine';
import { setParentLayer, parentLayers } from './layerParent';
import { validateProject } from './validate';
import { describeProject } from './describe';
import { compileShort, decompileProject } from './dsl';

function project() {
  const p = createProject();
  p.assets.push(createVectorAsset('rect', { id: 'va' }));
  const T = (x: number, rotation = 0) => ({ x, y: 0, scaleX: 1, scaleY: 1, rotation, opacity: 1 });
  p.objects.push(createSceneObject('va', { id: 'arm', zOrder: 0, base: T(100, 90) }), createSceneObject('va', { id: 'hand', zOrder: 1, base: T(150) }));
  return p;
}

describe('setParentLayer', () => {
  it('keeps the place by default and lists the link', () => {
    const p = setParentLayer(project(), 'hand', 'arm');
    const hand = p.objects.find((o) => o.id === 'hand')!;
    expect(hand.followId).toBe('arm');
    expect(hand.base.rotation).toBeCloseTo(-90);
    expect(parentLayers(p)).toEqual([{ id: 'hand', follows: 'arm', followers: [] }]);
    expect(setParentLayer(p, 'hand', 'arm')).toBe(p);
  });

  it('refuses grouped objects, itself and loops', () => {
    const p = project();
    p.objects.push(createGroupObject({ id: 'g', anchorX: 0, anchorY: 0, zOrder: 2 }));
    p.objects[1] = { ...p.objects[1], parentId: 'g' };
    expect(() => setParentLayer(p, 'hand', 'arm')).toThrow(/inside a group/);
    expect(() => setParentLayer(project(), 'hand', 'hand')).toThrow(/itself/);
    const linked = setParentLayer(project(), 'hand', 'arm');
    expect(() => setParentLayer(linked, 'arm', 'hand')).toThrow(/would loop/);
  });
});

describe('agent feedback for follows', () => {
  it('describe shows follows=, validate flags bad links', () => {
    const linked = setParentLayer(project(), 'hand', 'arm', { keepPlace: false });
    expect(describeProject(linked)).toContain('follows=arm');
    expect(validateProject(linked).filter((i) => i.code.startsWith('follow'))).toEqual([]);
    const missing = { ...linked, objects: linked.objects.map((o) => (o.id === 'hand' ? { ...o, followId: 'gone' } : o)) };
    expect(validateProject(missing).map((i) => i.code)).toContain('follow-missing');
    const loop = { ...linked, objects: linked.objects.map((o) => (o.id === 'arm' ? { ...o, followId: 'hand' } : o)) };
    expect(validateProject(loop).map((i) => i.code)).toContain('follow-loop');
    const grouped = { ...linked, objects: [...linked.objects.map((o) => (o.id === 'hand' ? { ...o, parentId: 'g' } : o)), createGroupObject({ id: 'g', anchorX: 0, anchorY: 0, zOrder: 3 })] };
    expect(validateProject(grouped).map((i) => i.code)).toContain('follow-grouped');
  });

  it('the DSL writes and reads follows', () => {
    const p = compileShort({
      meta: { width: 400, height: 300 },
      objects: [
        { type: 'rect', id: 'arm', x: 100, y: 100, width: 80, height: 20 },
        { type: 'rect', id: 'hand', x: 80, y: 0, width: 20, height: 20, follows: 'arm' },
      ],
    });
    expect(p.objects.find((o) => o.id === 'hand')!.followId).toBe('arm');
    const short = decompileProject(p);
    expect(short.objects?.find((o) => o.id === 'hand')).toMatchObject({ follows: 'arm' });
    expect(() => compileShort({ meta: { width: 10, height: 10 }, objects: [{ type: 'rect', id: 'x', x: 0, y: 0, width: 1, height: 1, follows: 3 as unknown as string }] })).toThrow(/follows must be an object id/);
  });
});
