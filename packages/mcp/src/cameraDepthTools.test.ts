import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp set_depth (roadmap 16)', () => {
  it('sets depth and attach, describes them, clears and undoes', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'sky', x: 0, y: 0, width: 200, height: 100 });
    runTool(s, 'add_rect', { id: 'hud', x: 10, y: 10, width: 40, height: 10 });
    const r = runTool(s, 'set_depth', { ids: ['sky'], depth: 1000 });
    expect(textOf(r)).toContain('Depth 1000 on sky.');
    expect(textOf(r)).toContain('depth=1000 (pans 50%)');
    expect(textOf(runTool(s, 'set_depth', { ids: ['hud'], attach: true }))).toContain('ATTACHED to camera');
    expect(s.project.objects.find((o) => o.id === 'hud')?.attachToCamera).toBe(true);
    runTool(s, 'set_depth', { ids: ['sky'], depth: null });
    expect('depth' in s.project.objects.find((o) => o.id === 'sky')!).toBe(false);
    runTool(s, 'undo', {});
    expect(s.project.objects.find((o) => o.id === 'sky')?.depth).toBe(1000);
  });

  it('fails loud on bad input and inside a symbol', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_rect', { id: 'r', x: 0, y: 0, width: 20, height: 20 });
    expect(() => runTool(s, 'set_depth', { ids: ['r'], depth: -2000 })).toThrow(/between -900 and 100000/);
    expect(() => runTool(s, 'set_depth', { ids: ['nope'], depth: 10 })).toThrow(/no object "nope"/);
    expect(() => runTool(s, 'set_depth', { ids: ['r'] })).toThrow(/depth and\/or attachToCamera/);
    runTool(s, 'create_symbol', { objectIds: ['r'], symbolId: 'sym', instanceId: 'i1', name: 'S' });
    runTool(s, 'edit_symbol', { symbolId: 'sym' });
    expect(() => runTool(s, 'set_depth', { ids: ['r'], depth: 10 })).toThrow(/not inside a symbol/);
  });
});
