import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp data drivers (roadmap 16)', () => {
  it('adds a table from a file, binds, re-imports, unbinds; undo works', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-data-'));
    writeFileSync(join(dir, 'sales.csv'), 'year,units\n2020,1\n2021,3\n');
    const s: Session = { project: createProject({ fps: 10 }) };
    runTool(s, 'add_rect', { id: 'bar', x: 0, y: 0, width: 10, height: 10 });
    const added = runTool(s, 'add_data_table', { path: join(dir, 'sales.csv'), id: 'sales' });
    expect(textOf(added)).toContain('Added data table "sales" (sales): 2 rows, columns year, units.');
    const bound = runTool(s, 'bind_driver', { objectId: 'bar', property: 'height', table: 'sales', column: 'units', every: 1, scale: 10 });
    expect(bound.isError).toBeFalsy();
    const h = () => s.project.objects.find((o) => o.id === 'bar')!.tracks.height?.map((k) => k.value);
    expect(h()).toEqual([10, 30]);
    runTool(s, 'set_data_table', { id: 'sales', columns: ['units'], rows: [[5]] });
    expect(h()).toEqual([50]);
    runTool(s, 'undo', {});
    expect(h()).toEqual([10, 30]);
    runTool(s, 'unbind_driver', { objectId: 'bar', property: 'height', restore: true });
    expect(h()).toBeUndefined();
  });

  it('reports bad input', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'bar', x: 0, y: 0, width: 10, height: 10 });
    expect(textOf(runTool(s, 'add_data_table', {}))).toMatch(/exactly one/);
    expect(textOf(runTool(s, 'bind_driver', { objectId: 'bar', property: 'y' }))).toMatch(/table/);
    expect(textOf(runTool(s, 'bind_driver', { objectId: 'bar', property: 'y', table: 'nope', column: 'x' }))).toMatch(/no data table/);
    expect(textOf(runTool(s, 'unbind_driver', { objectId: 'bar', property: 'y' }))).toMatch(/no driver/);
  });
});
