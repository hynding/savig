import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp break_apart / distribute_to_layers (roadmap 16)', () => {
  it('splits a title into letters, outlines them, and undoes', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_text', { id: 'title', content: 'GO!', x: 50, y: 50, fontSize: 60 });
    const r = runTool(s, 'break_apart', { ids: ['title'] });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toContain('Broke apart title; now title-1, title-2, title-3.');
    expect(s.project.objects.map((o) => o.name)).toEqual(['G', 'O', '!']);
    runTool(s, 'break_apart', { ids: ['title-1', 'title-2', 'title-3'] });
    expect(s.project.objects.every((o) => s.project.assets.find((a) => a.id === o.assetId)?.kind === 'vector')).toBe(true);
    runTool(s, 'undo', {});
    runTool(s, 'undo', {});
    expect(s.project.objects.map((o) => o.id)).toEqual(['title']);
  });

  it('breaks an instance into a group and distributes its parts to layers', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'a', x: 0, y: 0, width: 20, height: 20 });
    runTool(s, 'add_rect', { id: 'b', x: 40, y: 0, width: 20, height: 20 });
    runTool(s, 'create_symbol', { objectIds: ['a', 'b'], symbolId: 'pair', instanceId: 'p1', name: 'Pair' });
    runTool(s, 'break_apart', { ids: ['p1'] });
    expect(s.project.objects.find((o) => o.id === 'p1')?.isGroup).toBe(true);
    const r = runTool(s, 'distribute_to_layers', { ids: ['p1'] });
    expect(textOf(r)).toMatch(/^Distributed p1-a, p1-b to their own layers\./);
    expect(s.project.objects.every((o) => !o.parentId)).toBe(true);
  });

  it('reports what it skips', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'r', x: 0, y: 0, width: 20, height: 20 });
    expect(() => runTool(s, 'break_apart', { ids: ['r'] })).toThrow(/already a shape/);
  });
});

describe('mcp transform_frames (roadmap 16)', () => {
  it('moves every drawing of a flipbook together', () => {
    const s: Session = { project: createProject({ fps: 10 }) };
    runTool(s, 'add_frame_layer', { id: 'L', keys: [0, 0.1] });
    runTool(s, 'add_rect', { id: 'a', x: 0, y: 0, width: 10, height: 10, layerId: 'L', time: 0 });
    runTool(s, 'add_rect', { id: 'b', x: 20, y: 0, width: 10, height: 10, layerId: 'L', time: 0.1 });
    const r = runTool(s, 'transform_frames', { layerId: 'L', dx: 5 });
    expect(textOf(r)).toMatch(/^Transformed 2 drawings on "L": a, b./);
    expect(s.project.objects.find((o) => o.id === 'b')!.base.x).toBeCloseTo(25, 6);
    expect(() => runTool(s, 'transform_frames', { layerId: 'a' })).toThrow(/not a frame-by-frame layer/);
  });
});
