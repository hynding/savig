import { describe, expect, it } from 'vitest';
import { createProject, type TextAsset } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const asset = (s: Session, id: string) => {
  const o = s.project.objects.find((x) => x.id === id)!;
  return s.project.assets.find((a) => a.id === o.assetId) as TextAsset;
};

describe('mcp rich text (roadmap 17 slice 4)', () => {
  it('add_text takes paragraph settings; set_text_style styles a range', () => {
    const s: Session = { project: createProject() };
    const r = runTool(s, 'add_text', { id: 't', content: 'One two three four five six', x: 0, y: 0, width: 90, align: 'justify', bold: true });
    expect(textOf(r)).toContain('wrap 90 justify bold');
    expect(asset(s, 't').breaks!.length).toBeGreaterThan(0);
    runTool(s, 'set_text_style', { id: 't', start: 4, end: 7, italic: true, fill: '#00f' });
    expect(asset(s, 't').styles).toEqual([{ start: 4, end: 7, italic: true, fill: '#00f' }]);
    runTool(s, 'set_text_style', { id: 't', width: null, align: null });
    expect(asset(s, 't').width).toBeUndefined();
    runTool(s, 'undo', {});
    expect(asset(s, 't').width).toBe(90);
  });

  it('set_text_field makes dynamic and input fields and back', () => {
    const s: Session = { project: createProject() };
    runTool(s, 'add_text', { id: 't', content: 'Hi {name}', x: 0, y: 0 });
    expect(textOf(runTool(s, 'set_text_field', { id: 't', kind: 'dynamic' }))).toContain('FIELD dynamic shows {name}');
    runTool(s, 'add_text', { id: 'in', content: 'Ann', x: 0, y: 40 });
    expect(textOf(runTool(s, 'set_text_field', { id: 'in', kind: 'input', variable: 'name', maxChars: 10 }))).toContain('FIELD input→name max 10');
    runTool(s, 'set_text_field', { id: 'in', kind: 'static' });
    expect(asset(s, 'in').field).toBeUndefined();
    expect(() => runTool(s, 'set_text_field', { id: 't', kind: 'input' })).toThrow(/a field is/);
  });
});
