import { describe, it, expect } from 'vitest';
import { createProject } from './project';
import { promoteToMultiScene, demoteToSingleScene } from './scenes';
import {
  hasTag,
  normalizeMarkers,
  normalizeNotes,
  normalizeTags,
  parseTagList,
  sceneMarkers,
  stripAuthoringNotes,
  withNotes,
  withSceneMarkers,
  NOTES_MAX,
  TAGS_MAX,
} from './notes';
import type { Project, SceneObject } from './types';

describe('notes helpers', () => {
  it('normalizes notes: blank is none, long is capped', () => {
    expect(normalizeNotes('  ')).toBeUndefined();
    expect(normalizeNotes(5)).toBeUndefined();
    expect(normalizeNotes('hi\nthere')).toBe('hi\nthere');
    expect(normalizeNotes('x'.repeat(NOTES_MAX + 5))!.length).toBe(NOTES_MAX);
  });

  it('normalizes tags: trimmed, collapsed, de-duplicated case-insensitively, capped', () => {
    expect(normalizeTags([' Hero ', 'hero', 'walk  cycle', '', 3, 'BG'])).toEqual(['Hero', 'walk cycle', 'BG']);
    expect(normalizeTags([])).toBeUndefined();
    expect(normalizeTags('hero')).toBeUndefined();
    expect(normalizeTags(Array.from({ length: 50 }, (_, i) => `t${i}`))!.length).toBe(TAGS_MAX);
    expect(parseTagList('walk, hero ,  draft,,')).toEqual(['walk', 'hero', 'draft']);
    expect(hasTag(['Hero'], ' hero ')).toBe(true);
    expect(hasTag(['Hero'], 'her')).toBe(false);
  });

  it('withNotes keeps, sets and clears fields, and returns the same object for no change', () => {
    const o = { id: 'a', notes: 'n', tags: ['x'] };
    expect(withNotes(o, {})).toBe(o);
    expect(withNotes(o, { notes: 'n' })).toBe(o);
    expect(withNotes(o, { notes: 'm' })).toEqual({ id: 'a', notes: 'm', tags: ['x'] });
    const cleared = withNotes(o, { notes: null, tags: [] });
    expect(cleared).toEqual({ id: 'a' });
    expect('notes' in cleared).toBe(false);
  });

  it('normalizes markers: drops bad ones, sorts, makes ids unique', () => {
    expect(
      normalizeMarkers([
        { id: 'b', time: 2, label: ' two ' },
        { id: 'b', time: 1, label: 'one' },
        { time: -1, label: 'neg' },
        { time: 3, label: '  ' },
        { time: NaN, label: 'nan' },
        null,
      ]),
    ).toEqual([
      { id: 'b-2', time: 1, label: 'one' },
      { id: 'b', time: 2, label: 'two' },
    ]);
    expect(normalizeMarkers([])).toBeUndefined();
  });
});

describe('scene markers', () => {
  it('lives on the project when single-scene and moves into scene 0 on promote, back on demote', () => {
    let p = createProject();
    p = withSceneMarkers(p, null, [{ id: 'm', time: 1, label: 'beat' }]);
    expect(sceneMarkers(p)).toEqual([{ id: 'm', time: 1, label: 'beat' }]);
    const multi = promoteToMultiScene(p);
    expect(multi.markers).toBeUndefined();
    expect(multi.scenes![0].markers).toEqual([{ id: 'm', time: 1, label: 'beat' }]);
    expect(sceneMarkers(multi, multi.scenes![0].id)).toHaveLength(1);
    const withSceneNotes: Project = { ...multi, notes: 'doc', tags: ['a'], scenes: [{ ...multi.scenes![0], notes: 'scene', tags: ['A', 'b'] }] };
    const back = demoteToSingleScene(withSceneNotes);
    expect(back.markers).toEqual([{ id: 'm', time: 1, label: 'beat' }]);
    expect(back.notes).toBe('doc\n\nscene');
    expect(back.tags).toEqual(['a', 'b']);
  });

  it('an empty list removes the field (parity)', () => {
    const p = withSceneMarkers(withSceneMarkers(createProject(), null, [{ id: 'm', time: 0, label: 'x' }]), null, []);
    expect('markers' in p).toBe(false);
  });

  it('promote of a project without markers adds no field', () => {
    const multi = promoteToMultiScene(createProject());
    expect('markers' in multi.scenes![0]).toBe(false);
  });
});

describe('stripAuthoringNotes', () => {
  const obj = (id: string, extra: Partial<SceneObject> = {}) => ({ ...(createProject().objects[0] ?? {}), id, name: id, assetId: 'x', zOrder: 0, anchorX: 0, anchorY: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {}, ...extra }) as SceneObject;

  it('returns the same project when there is nothing to strip', () => {
    const p = { ...createProject(), objects: [obj('a')] };
    expect(stripAuthoringNotes(p)).toBe(p);
  });

  it('removes notes, tags and markers everywhere', () => {
    const p: Project = {
      ...createProject(),
      notes: 'doc',
      tags: ['t'],
      objects: [],
      assets: [{ kind: 'symbol', id: 'sym', name: 'S', objects: [obj('in', { notes: 'secret' })] } as never],
      scenes: [{ id: 's', name: 'S', duration: 1, objects: [obj('a', { tags: ['x'] }), obj('b')], notes: 'n', markers: [{ id: 'm', time: 0, label: 'l' }] }],
    };
    const out = stripAuthoringNotes(p);
    expect(JSON.stringify(out)).not.toMatch(/"notes"|"tags"|"markers"/);
    expect(out.scenes![0].objects[1]).toBe(p.scenes![0].objects[1]);
  });
});
