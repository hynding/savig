import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject } from '@savig/engine';
import { sanitizeNotes } from './sanitizeNotes';
import { migrateProject } from './migrate';

describe('sanitizeNotes', () => {
  it('keeps good notes, tags and markers and drops bad ones', () => {
    const p = createProject();
    const o = createSceneObject('a', { id: 'o' });
    p.objects.push({ ...o, notes: 42, tags: ['Hero', 'hero', 7, ' bg '] } as never);
    Object.assign(p, { notes: 'doc', tags: 'nope', markers: [{ id: 'm', time: 1, label: 'beat' }, { time: -2, label: 'bad' }] });
    const out = sanitizeNotes(p);
    expect('notes' in out.objects[0]).toBe(false);
    expect(out.objects[0].tags).toEqual(['Hero', 'bg']);
    expect(out.notes).toBe('doc');
    expect('tags' in out).toBe(false);
    expect(out.markers).toEqual([{ id: 'm', time: 1, label: 'beat' }]);
  });

  it('cleans scene fields and leaves plain projects untouched', () => {
    const plain = createProject();
    plain.objects.push(createSceneObject('a', { id: 'x' }));
    expect(sanitizeNotes(plain)).toBe(plain);
    const multi = { ...createProject(), scenes: [{ id: 's', name: 'S', duration: 1, objects: [], notes: '  ', markers: 'x' }] } as never;
    const out = sanitizeNotes(multi);
    expect(out.scenes![0]).toEqual({ id: 's', name: 'S', duration: 1, objects: [] });
  });

  it('runs on load', () => {
    const p = createProject();
    Object.assign(p, { tags: [' a ', 'A'] });
    expect(migrateProject(JSON.parse(JSON.stringify(p))).tags).toEqual(['a']);
  });
});
