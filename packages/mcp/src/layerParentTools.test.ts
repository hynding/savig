import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp set_parent_layer (roadmap 20)', () => {
  it('links in place, describes the link, unlinks', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'arm', x: 100, y: 100, width: 80, height: 20 });
    runTool(s, 'add_rect', { id: 'hand', x: 180, y: 100, width: 20, height: 20 });
    const r = runTool(s, 'set_parent_layer', { id: 'hand', parent: 'arm' });
    expect(textOf(r)).toContain('"hand" now follows "arm"');
    expect(s.project.objects.find((o) => o.id === 'hand')!.followId).toBe('arm');
    expect(textOf(runTool(s, 'describe', {}))).toContain('follows=arm');
    runTool(s, 'set_parent_layer', { id: 'hand', parent: null });
    expect(s.project.objects.find((o) => o.id === 'hand')!.followId).toBeUndefined();
    expect(s.project.objects.find((o) => o.id === 'hand')!.base.x).toBeCloseTo(180);
  });

  it('keepPlace false writes the link as-is; loops and unknown ids fail loud', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'arm', x: 100, y: 100, width: 80, height: 20 });
    runTool(s, 'add_rect', { id: 'hand', x: 80, y: 0, width: 20, height: 20 });
    runTool(s, 'set_parent_layer', { id: 'hand', parent: 'arm', keepPlace: false });
    expect(s.project.objects.find((o) => o.id === 'hand')!.base.x).toBe(80);
    expect(() => runTool(s, 'set_parent_layer', { id: 'arm', parent: 'hand' })).toThrow(/would loop/);
    expect(() => runTool(s, 'set_parent_layer', { id: 'hand', parent: 'nope' })).toThrow(/no object "nope"/);
    expect(() => runTool(s, 'set_parent_layer', { id: 'nope', parent: 'arm' })).toThrow(/no object "nope"/);
  });
});
