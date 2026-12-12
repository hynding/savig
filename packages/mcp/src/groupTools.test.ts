import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

function pair(): Session {
  const s: Session = { project: createProject() };
  run(s, 'add_rect', { id: 'a', x: 0, y: 0, width: 20, height: 20 });
  run(s, 'add_ellipse', { id: 'b', x: 40, y: 0, width: 20, height: 20 });
  return s;
}

describe('mcp/group and symbol tools', () => {
  it('group and ungroup', () => {
    const s = pair();
    expect(textOf(run(s, 'group', { ids: ['a', 'b'], id: 'g', name: 'Pair' }))).toContain('Grouped a, b as "g"');
    expect(textOf(run(s, 'find_objects', { parentId: 'g' }))).toContain('a "');
    run(s, 'update_object', { objectId: 'g', x: 10 });
    expect(textOf(run(s, 'ungroup', { ids: ['g'] }))).toContain('freed a, b');
    expect(s.project.objects.find((o) => o.id === 'a')!.base.x).toBe(10);
    run(s, 'undo', { steps: 2 });
    expect(s.project.objects.some((o) => o.id === 'g' && o.base.x === 0)).toBe(true);
  });

  it('create_symbol, place_instance, and edit_symbol change every instance', () => {
    const s = pair();
    run(s, 'create_symbol', { objectIds: ['a', 'b'], symbolId: 'sym', instanceId: 'i1', name: 'Pair' });
    run(s, 'place_instance', { symbolId: 'sym', id: 'i2', x: 200, y: 100 });
    expect(s.project.objects.map((o) => o.id)).toEqual(['i1', 'i2']);

    const r = run(s, 'edit_symbol', { symbolId: 'sym' });
    expect(textOf(r)).toContain('Editing inside symbol "sym"');
    expect(textOf(run(s, 'find_objects'))).toMatch(/^a ".*" \(vector\) z=0\nb /);
    run(s, 'set_style', { objectId: 'a', fill: '#123456' });
    run(s, 'add_rect', { id: 'c', x: 0, y: 30, width: 5, height: 5 });
    const sym = s.project.assets.find((x) => x.id === 'sym')!;
    expect(sym.kind === 'symbol' && sym.objects.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(s.project.objects.map((o) => o.id)).toEqual(['i1', 'i2']); // the scene is untouched
    expect(() => run(s, 'place_instance', { symbolId: 'sym' })).toThrow(/contain itself/);
    expect(run(s, 'create_symbol', { objectIds: ['c'] }).isError).toBe(true);

    run(s, 'exit_symbol');
    expect(s.editingSymbolId).toBeUndefined();
    expect(textOf(run(s, 'find_objects'))).toMatch(/^i1 /);
  });

  it('edit_symbol refuses unknown symbols; undo leaves a symbol that no longer exists', () => {
    const s = pair();
    expect(run(s, 'edit_symbol', { symbolId: 'nope' }).isError).toBe(true);
    run(s, 'create_symbol', { objectIds: ['a'], symbolId: 'sym' });
    run(s, 'edit_symbol', { symbolId: 'sym' });
    run(s, 'undo'); // undoes create_symbol (edit_symbol is not a document change)
    expect(s.editingSymbolId).toBeUndefined();
    expect(s.project.objects.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('selecting a scene or loading a document leaves the symbol', () => {
    const s = pair();
    run(s, 'create_symbol', { objectIds: ['a'], symbolId: 'sym' });
    run(s, 'edit_symbol', { symbolId: 'sym' });
    run(s, 'new_short', {});
    expect(s.editingSymbolId).toBeUndefined();
  });

  it('load_dsl builds groups and symbols, and get_dsl writes them back', () => {
    const s: Session = { project: createProject() };
    run(s, 'load_dsl', {
      doc: {
        symbols: [{ id: 'dot', objects: [{ type: 'ellipse', id: 'd', x: 0, y: 0, width: 8, height: 8 }] }],
        objects: [{ type: 'group', id: 'row', children: [{ type: 'instance', symbol: 'dot', id: 'd1', x: 10, y: 10 }, { type: 'instance', symbol: 'dot', id: 'd2', x: 30, y: 10 }] }],
      },
    });
    const dsl = JSON.parse(textOf(run(s, 'get_dsl')));
    expect(dsl.symbols[0].id).toBe('dot');
    expect(dsl.objects[0]).toMatchObject({ type: 'group', id: 'row' });
    expect(dsl.objects[0].children.map((c: { id: string }) => c.id)).toEqual(['d1', 'd2']);
  });
});
