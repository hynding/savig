import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp find / find_replace / outline (roadmap 17 slice 8)', () => {
  it('finds, replaces (one undo step) and outlines', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_text', { id: 'a', content: 'Hello cat', x: 0, y: 0 });
    runTool(s, 'add_text', { id: 'b', content: 'cat nap', x: 0, y: 40 });
    const found = textOf(runTool(s, 'find', { kind: 'text', find: 'cat' }));
    expect(found).toContain('2 places:');
    expect(found).toMatch(/text:\S+: Text "Hello cat" = "Hello cat" @a/);
    expect(textOf(runTool(s, 'find', { kind: 'text', find: 'dog' }))).toBe('No matches.');
    expect(textOf(runTool(s, 'find_replace', { kind: 'text', find: 'cat', replace: 'dog' }))).toContain('Replaced 2 places.');
    expect(textOf(runTool(s, 'find', { kind: 'text', find: 'dog' }))).toContain('2 places');
    runTool(s, 'undo', {});
    expect(textOf(runTool(s, 'find', { kind: 'text', find: 'dog' }))).toBe('No matches.');
    expect(textOf(runTool(s, 'describe', { outline: true }))).toContain('- Scene "Scene 1"');
    const tree = JSON.parse(textOf(runTool(s, 'outline', {})));
    expect(tree.scenes[0].children.map((n: { objectId: string }) => n.objectId).sort()).toEqual(['a', 'b']);
    expect(() => runTool(s, 'find', { kind: 'text', find: '(', regex: true })).toThrow(/invalid pattern/);
  });
});
