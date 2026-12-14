import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp pencil_path (roadmap 16)', () => {
  it('draws a cleaned-up stroke, reports the shape, and undoes', () => {
    const s: Session = { project: createProject() };
    const box = [
      ...Array.from({ length: 20 }, (_, i) => ({ x: 10 + i * 5, y: 10 + (i % 2) })),
      ...Array.from({ length: 20 }, (_, i) => ({ x: 110 + (i % 2), y: 10 + i * 4 })),
      ...Array.from({ length: 20 }, (_, i) => ({ x: 110 - i * 5, y: 90 + (i % 2) })),
      ...Array.from({ length: 21 }, (_, i) => ({ x: 10 + (i % 2), y: 90 - i * 4 })),
    ];
    const r = runTool(s, 'pencil_path', { points: box, mode: 'straighten', id: 'box' });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toContain('Drew pencil path "box": rectangle with 4 nodes.');
    expect(s.project.objects.map((o) => o.id)).toEqual(['box']);
    runTool(s, 'undo', {});
    expect(s.project.objects).toHaveLength(0);
  });

  it('reports bad input', () => {
    const s: Session = { project: createProject() };
    expect(runTool(s, 'pencil_path', { points: 'nope' }).isError).toBe(true);
    expect(() => runTool(s, 'pencil_path', { points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], mode: 'crayon' })).toThrow(/mode/);
    expect(s.project.objects).toHaveLength(0);
  });
});
