import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { addRect } from './build';
import { addScene } from './scenes';
import { compileShort, decompileProject } from './dsl';
import { describeProject } from './describe';
import { validateProject } from './validate';
import { findObjects } from './objects';
import { checkShortDoc } from './schemaCheck';
import { addMarker, listMarkers, markerTime, removeMarker, setDocumentNotes, setObjectNotes, setSceneNotes, updateMarker } from './notes';

describe('core notes', () => {
  it('sets object and document notes; unknown ids throw', () => {
    const added = addRect(createProject(), { x: 0, y: 0, width: 10, height: 10, id: 'box' });
    let project = setObjectNotes(added.project, added.id, { notes: 'placeholder', tags: ['todo'] });
    project = setDocumentNotes(project, { tags: ['client'] });
    expect(project.objects[0]).toMatchObject({ notes: 'placeholder', tags: ['todo'] });
    expect(project.tags).toEqual(['client']);
    expect(() => setObjectNotes(project, 'nope', { notes: 'x' })).toThrow(/No object "nope"/);
  });

  it('adds, finds, moves and removes markers by id or label', () => {
    let { project } = addMarker(createProject(), { time: 1, label: 'beat' });
    ({ project } = addMarker(project, { time: 0.5, label: 'intro', id: 'i' }));
    expect(listMarkers(project).map((m) => m.label)).toEqual(['intro', 'beat']);
    expect(markerTime(project, 'BEAT')).toBe(1);
    project = updateMarker(project, 'i', { time: 2 });
    expect(listMarkers(project).map((m) => m.label)).toEqual(['beat', 'intro']);
    project = removeMarker(project, 'beat');
    expect(listMarkers(project)).toEqual([{ id: 'i', time: 2, label: 'intro' }]);
    expect(() => removeMarker(project, 'nope')).toThrow(/No marker "nope" \(markers: i "intro" @2s\)/);
    expect(() => addMarker(project, { time: -1, label: 'x' })).toThrow(/0 seconds or more/);
  });

  it('needs a scene when there are several', () => {
    let p = addScene(addScene(createProject()).project).project;
    expect(() => addMarker(p, { time: 0, label: 'x' })).toThrow(/several scenes/);
    p = addMarker(p, { time: 0, label: 'x', scene: 1 }).project;
    expect(p.scenes![1].markers).toHaveLength(1);
    p = setSceneNotes(p, 1, { notes: 'second' });
    expect(p.scenes![1].notes).toBe('second');
    expect(() => setSceneNotes(p, 'missing', { notes: 'x' })).toThrow(/No scene "missing"/);
  });

  it('describe shows notes, tags and markers; validate warns on a marker past the end', () => {
    let { project } = addRect(createProject({ duration: 2, durationMode: 'manual' }), { x: 0, y: 0, width: 10, height: 10, id: 'box' });
    project = setObjectNotes(project, 'box', { notes: 'line one\nline two', tags: ['hero'] });
    project = setDocumentNotes(project, { notes: 'A pitch', tags: ['draft'] });
    project = addMarker(project, { time: 5, label: 'late' }).project;
    const text = describeProject(project);
    expect(text).toContain('Tags: draft');
    expect(text).toContain('Notes: "A pitch"');
    expect(text).toContain('Markers: "late"@5s');
    expect(text).toContain('tags=[hero] | notes: "line one / line two"');
    expect(validateProject(project).filter((i) => i.code === 'marker-out-of-range')).toHaveLength(1);
  });

  it('findObjects filters by tag and searches notes', () => {
    let p = addRect(createProject(), { x: 0, y: 0, width: 1, height: 1, id: 'a' }).project;
    p = addRect(p, { x: 0, y: 0, width: 1, height: 1, id: 'b' }).project;
    p = setObjectNotes(p, 'a', { tags: ['Hero'] });
    p = setObjectNotes(p, 'b', { notes: 'swap for the final logo' });
    expect(findObjects(p, { tag: 'hero' }).map((r) => r.id)).toEqual(['a']);
    expect(findObjects(p, { text: 'LOGO' }).map((r) => r.id)).toEqual(['b']);
    expect(findObjects(p, { text: 'her' }).map((r) => r.id)).toEqual(['a']);
    expect(findObjects(p, { tag: 'a' })).toEqual([]);
    expect(findObjects(p, { tag: 'hero' })[0].tags).toEqual(['Hero']);
  });
});

describe('DSL notes', () => {
  it('compiles and round-trips notes, tags and markers on objects, groups, frames, bones and the doc', () => {
    const doc = {
      meta: { width: 100, height: 100, duration: 2 },
      notes: 'doc notes',
      tags: ['draft'],
      markers: [{ t: 1, label: 'beat', id: 'b1' }],
      objects: [
        { type: 'rect', id: 'r', x: 0, y: 0, width: 5, height: 5, notes: 'rect note', tags: ['bg'] },
        { type: 'group', id: 'g', tags: ['grp'], children: [{ type: 'ellipse', id: 'e', x: 10, y: 10, width: 4, height: 4 }] },
        { type: 'frames', id: 'f', notes: 'cels', keys: [{ time: 0, objects: [{ type: 'rect', x: 0, y: 0, width: 1, height: 1 }] }] },
        { type: 'bone', id: 'bone', x: 50, y: 50, length: 20, tags: ['arm'] },
      ],
    } as const;
    expect(checkShortDoc(doc)).toEqual([]);
    const p = compileShort(doc as never);
    expect(p).toMatchObject({ notes: 'doc notes', tags: ['draft'], markers: [{ id: 'b1', time: 1, label: 'beat' }] });
    const by = (id: string) => p.objects.find((o) => o.id === id)!;
    expect(by('r')).toMatchObject({ notes: 'rect note', tags: ['bg'] });
    expect(by('g').tags).toEqual(['grp']);
    expect(by('f').notes).toBe('cels');
    expect(by('bone').tags).toEqual(['arm']);
    const back = decompileProject(p);
    expect(back).toMatchObject({ notes: 'doc notes', tags: ['draft'], markers: [{ t: 1, label: 'beat', id: 'b1' }] });
    const again = compileShort(back);
    for (const id of ['r', 'g', 'f', 'bone']) {
      const a = again.objects.find((o) => o.id === id)!;
      expect([a.notes, a.tags]).toEqual([by(id).notes, by(id).tags]);
    }
  });

  it('scenes carry their own notes, tags and markers; doc markers with scenes are refused', () => {
    const doc = {
      scenes: [
        { name: 'One', duration: 1, objects: [], notes: 'opening', tags: ['intro'], markers: [{ t: 0.5, label: 'hit' }] },
        { name: 'Two', duration: 1, objects: [] },
      ],
    };
    const p = compileShort(doc);
    expect(p.scenes![0]).toMatchObject({ notes: 'opening', tags: ['intro'], markers: [{ time: 0.5, label: 'hit' }] });
    expect('notes' in p.scenes![1]).toBe(false);
    const back = decompileProject(p);
    expect(back.scenes![0]).toMatchObject({ notes: 'opening', tags: ['intro'], markers: [{ t: 0.5, label: 'hit' }] });
    expect(() => compileShort({ ...doc, markers: [{ t: 0, label: 'x' }] })).toThrow(/markers go on each scene/);
    expect(() => compileShort({ objects: [], markers: [{ t: -1, label: 'x' }] })).toThrow(/time t of 0 or more/);
  });

  it('a doc without notes compiles exactly as before (parity)', () => {
    const p = compileShort({ objects: [{ type: 'rect', id: 'r', x: 0, y: 0, width: 5, height: 5 }] });
    expect(JSON.stringify(p)).not.toMatch(/"notes"|"tags"|"markers"/);
  });
});
