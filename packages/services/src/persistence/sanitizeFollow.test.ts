import { describe, it, expect } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset } from '@savig/engine';
import { sanitizeFollow } from './sanitizeFollow';
import { migrateProject } from './migrate';

describe('sanitizeFollow', () => {
  it('keeps a valid follow and leaves a project without follows untouched', () => {
    const p = { ...createProject(), objects: [createSceneObject('a', { id: 'p' }), createSceneObject('a', { id: 'c', followId: 'p' })] };
    expect(sanitizeFollow(p)).toBe(p);
    const plain = createProject();
    expect(sanitizeFollow(plain)).toBe(plain);
  });

  it('drops a missing, self or non-string follow, in scenes and symbols too', () => {
    const bad = [
      createSceneObject('a', { id: 'a', followId: 'nope' }),
      createSceneObject('a', { id: 'b', followId: 'b' }),
      { ...createSceneObject('a', { id: 'c' }), followId: 42 as unknown as string },
    ];
    const sym = createSymbolAsset({ id: 's', name: 'S', objects: [createSceneObject('a', { id: 'x', followId: 'a' })] });
    const p = { ...createProject(), objects: bad, assets: [sym] };
    const out = sanitizeFollow(p);
    expect(out.objects.every((o) => !('followId' in o))).toBe(true);
    const outSym = out.assets[0];
    expect(outSym.kind === 'symbol' && 'followId' in outSym.objects[0]).toBe(false);
  });

  it('runs on load', () => {
    const p = { ...createProject(), objects: [createSceneObject('a', { id: 'a', followId: 'gone' })] };
    const loaded = migrateProject(JSON.parse(JSON.stringify(p)));
    expect('followId' in loaded.objects[0]).toBe(false);
  });
});
