import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createVectorAsset } from '@savig/engine';
import { setAccessibility } from './a11y';
import { describeProject } from './describe';
import { compileShort, decompileProject } from './dsl';
import { setPublishSettings } from './publish';
import { validateProject } from './validate';

const project = () => {
  const v = createVectorAsset('rect', { id: 'v' });
  return {
    ...createProject(),
    assets: [v],
    objects: [
      createSceneObject('v', { id: 'go', name: 'Go', behaviors: [{ id: 'b', event: 'click' as const, actions: [{ kind: 'play' as const }] }] }),
      createSceneObject('v', { id: 'bg', name: 'Background' }),
    ],
  };
};

describe('setAccessibility (roadmap 19)', () => {
  it('sets, merges and clears fields', () => {
    let p = setAccessibility(project(), ['go'], { name: 'Start', tabIndex: 1 });
    expect(p.objects[0].a11y).toEqual({ name: 'Start', tabIndex: 1 });
    p = setAccessibility(p, ['go'], { tabIndex: null, description: 'Plays it' });
    expect(p.objects[0].a11y).toEqual({ name: 'Start', description: 'Plays it' });
    p = setAccessibility(p, ['go'], { name: null, description: '' });
    expect('a11y' in p.objects[0]).toBe(false);
  });

  it('rejects bad input', () => {
    expect(() => setAccessibility(project(), ['nope'], { name: 'x' })).toThrow(/no object/);
    expect(() => setAccessibility(project(), ['go'], { tabIndex: 0 })).toThrow(/tabIndex/);
  });

  it('validate warns about unnamed buttons; describe shows the fields', () => {
    const p = project();
    expect(validateProject(p).filter((i) => i.code === 'unnamed-button').map((i) => i.objectId)).toEqual(['go']);
    const named = setAccessibility(setAccessibility(p, ['go'], { name: 'Start', tabIndex: 1 }), ['bg'], { hidden: true });
    expect(validateProject(named).some((i) => i.code === 'unnamed-button')).toBe(false);
    const text = describeProject(named);
    expect(text).toContain('a11y="Start" tab=1');
    expect(text).toContain('a11y=hidden');
  });

  it('the DSL carries it both ways, and publish settings take description and reducedMotion', () => {
    const p = compileShort({ objects: [{ type: 'rect', id: 'r', x: 0, y: 0, width: 10, height: 10, a11y: { name: 'Logo' } }] });
    expect(p.objects[0].a11y).toEqual({ name: 'Logo' });
    expect(JSON.stringify(decompileProject(p))).toContain('"a11y":{"name":"Logo"}');
    const pub = setPublishSettings(p, { description: 'A logo', reducedMotion: 'pause' });
    expect(pub.publish?.html).toEqual({ description: 'A logo', reducedMotion: 'pause' });
    expect(() => setPublishSettings(p, { reducedMotion: 'slow' as never })).toThrow(/invalid/);
  });
});
