import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

const rig = {
  id: 'kit',
  joints: { head: { pivot: { x: 100, y: 60 } } },
  parts: [
    { shape: { type: 'rect', id: 'body', x: 80, y: 60, width: 40, height: 60, style: { fill: '#3366ff' } } },
    { joint: 'head', shape: { type: 'ellipse', id: 'face', x: 100, y: 40, width: 40, height: 40, style: { fill: '#ffcc99' } } },
  ],
  swaps: {
    mouth: {
      joint: 'head',
      default: 'rest',
      options: Object.fromEntries(
        ['rest', 'MBP', 'AI', 'E', 'O', 'U', 'FV'].map((v, i) => [v, { type: 'rect', x: 94, y: 48, width: 12, height: 1 + i, style: { fill: '#550000' } }]),
      ),
    },
  },
};

describe('mcp/character tools', () => {
  it('add_character adds the rig with performances to the open document, undoable', () => {
    const s: Session = { project: createProject() };
    run(s, 'add_rect', { id: 'bg', x: 0, y: 0, width: 10, height: 10 });
    const r = run(s, 'add_character', {
      rig,
      keys: [{ t: 0, joints: { head: { rotation: -5 } } }, { t: 1, joints: { head: { rotation: 5 } } }],
      performances: [{ kind: 'say', slot: 'mouth', text: 'hello', start: 0.2 }, { kind: 'bounceIn' }],
    });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toMatch(/Added character "kit" \(\d+ objects, \d+ keys\)/);
    const ids = s.project.objects.map((o) => o.id);
    expect(ids[0]).toBe('bg');
    expect(ids).toEqual(expect.arrayContaining(['kit', 'kit:head', 'kit:face', 'kit:mouth.AI', 'kit:mouth.rest']));
    expect(s.project.objects.find((o) => o.id === 'kit:mouth.E')!.tracks.opacity?.length).toBeGreaterThan(0);
    run(s, 'undo');
    expect(s.project.objects.map((o) => o.id)).toEqual(['bg']);
  });

  it('add_character refuses a duplicate character id and leaves the document alone', () => {
    const s: Session = { project: createProject() };
    run(s, 'add_character', { rig });
    const before = s.project;
    expect(() => run(s, 'add_character', { rig })).toThrow(/"kit" is already in use/);
    expect(s.project).toBe(before);
  });

  it('add_character reports rig mistakes', () => {
    const s: Session = { project: createProject() };
    expect(() => run(s, 'add_character', { rig, performances: [{ kind: 'blink', slot: 'eyes', times: [1] }] })).toThrow(/unknown swap "eyes"/);
    expect(s.project.objects).toEqual([]);
  });

  it('add_objects drops DSL objects (with a group) into the current scene', () => {
    const s: Session = { project: createProject() };
    run(s, 'add_rect', { id: 'bg', x: 0, y: 0, width: 10, height: 10 });
    const r = run(s, 'add_objects', {
      objects: [{ type: 'group', id: 'g', children: [{ type: 'rect', id: 'r', x: 20, y: 20, width: 5, height: 5 }] }],
    });
    expect(r.isError).toBeFalsy();
    expect(s.project.objects.map((o) => o.id).sort()).toEqual(['bg', 'g', 'r']);
    expect(s.project.objects.find((o) => o.id === 'r')!.parentId).toBe('g');
    const bad = run(s, 'add_objects', { objects: [{ type: 'rect', x: 0, y: 0, width: 1, height: 1, fill: 'red' }] });
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toMatch(/style\.fill/);
  });

  it('two_link_ik returns the two angles and changes nothing', () => {
    const s: Session = { project: createProject() };
    const before = s.project;
    const r = run(s, 'two_link_ik', { root: { x: 0, y: 0 }, lengths: [40, 40], target: { x: 0, y: 80 } });
    expect(textOf(r)).toMatch(/^upper -?0(\.\d+)?°, lower -?0(\.\d+)?°$/);
    expect(s.project).toBe(before);
  });
});
