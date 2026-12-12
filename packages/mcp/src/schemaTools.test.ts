import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { saveSavig } from '@savig/services';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp schema checks (roadmap 15 slice 4)', () => {
  it('load_dsl refuses a malformed doc with pointed errors and loads nothing', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'keep', x: 0, y: 0, width: 5, height: 5 });
    const before = s.project;
    const r = runTool(s, 'load_dsl', { doc: { objects: [{ type: 'circle' }, { type: 'rect', x: 0, y: 0, width: 5, height: 5, fill: 'red' }] } });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toBe(
      "load_dsl: the doc doesn't match the ShortDoc schema; nothing was loaded.\n" +
        'objects[0]: unknown type "circle" (use one of rect, ellipse, path, text, image, frames, bone, group, instance)\n' +
        'objects[1]: unknown field "fill"; it goes inside "style" (style.fill)',
    );
    expect(s.project).toBe(before);
  });

  it('open_file lists schema problems in a hand-edited file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-schema-'));
    const s0: Session = { project: createProject() };
    runTool(s0, 'add_rect', { id: 'x', x: 0, y: 0, width: 5, height: 5 });
    const bad = { ...s0.project, objects: [{ ...s0.project.objects[0], colour: 'red' }] };
    writeFileSync(join(dir, 'bad.savig'), saveSavig({ project: bad as never, binaries: {} }));
    const s: Session = { project: createProject() };
    const r = runTool(s, 'open_file', { path: join(dir, 'bad.savig') });
    expect(textOf(r)).toContain('Schema problems (first 1):\nobjects[0]: unknown field "colour"');
  });
});
