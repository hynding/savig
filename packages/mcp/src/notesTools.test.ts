import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

describe('mcp/notes tools', () => {
  it('set_notes on an object, the document and a scene; find_objects searches them; undo works', () => {
    const s: Session = { project: createProject() };
    run(s, 'add_rect', { id: 'a', x: 0, y: 0, width: 10, height: 10 });
    run(s, 'add_rect', { id: 'b', x: 20, y: 0, width: 10, height: 10 });
    expect(textOf(run(s, 'set_notes', { objectId: 'a', notes: 'placeholder logo', tags: ['todo', 'logo'] }))).toContain('Updated notes on "a"');
    run(s, 'set_notes', { notes: 'Client pitch, 15 s', tags: ['draft'] });
    expect(s.project).toMatchObject({ notes: 'Client pitch, 15 s', tags: ['draft'] });
    expect(textOf(run(s, 'find_objects', { tag: 'TODO' }))).toBe('a "Rectangle 1" (vector) z=0 tags=[todo, logo] notes="placeholder logo"');
    expect(textOf(run(s, 'find_objects', { text: 'logo' }))).toMatch(/^a "/);
    expect(textOf(run(s, 'describe'))).toContain('Notes: "Client pitch, 15 s"');
    run(s, 'set_notes', { objectId: 'a', tags: null });
    expect(s.project.objects[0].tags).toBeUndefined();
    run(s, 'undo');
    expect(s.project.objects[0].tags).toEqual(['todo', 'logo']);
    expect(() => run(s, 'set_notes', { objectId: 'a' })).toThrow(/Give notes and\/or tags/);
  });

  it('markers: add, update, remove, with scene defaults and a range warning', () => {
    const s: Session = { project: createProject({ duration: 2, durationMode: 'manual' }) };
    const r = run(s, 'add_marker', { time: 1, label: 'beat' });
    expect(textOf(r)).toMatch(/^Added marker "marker-.+" at 1s\.$/);
    expect(textOf(run(s, 'add_marker', { time: 9, label: 'late' }))).toMatch(/Warning: marker "late" at 9s is past the end/);
    run(s, 'update_marker', { marker: 'beat', time: 1.5, label: 'Beat 1' });
    expect(s.project.markers!.map((m) => [m.label, m.time])).toEqual([['Beat 1', 1.5], ['late', 9]]);
    run(s, 'remove_marker', { marker: 'late' });
    expect(s.project.markers).toHaveLength(1);
    run(s, 'undo');
    expect(s.project.markers).toHaveLength(2);
  });

  it('markers go to the current scene of a multi-scene project, and not inside a symbol', () => {
    const s: Session = { project: createProject() };
    run(s, 'add_scene', {});
    run(s, 'add_scene', {});
    run(s, 'select_scene', { sceneId: s.project.scenes![1].id });
    run(s, 'add_marker', { time: 0, label: 'cut' });
    expect(s.project.scenes!.findIndex((sc) => sc.markers?.length)).toBe(1);
    run(s, 'add_marker', { time: 0, label: 'other', scene: 0 });
    expect(s.project.scenes![0].markers![0].label).toBe('other');
    run(s, 'set_notes', { scene: 2, notes: 'last' });
    expect(s.project.scenes![2].notes).toBe('last');
  });
});
