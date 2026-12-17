import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp brush_path symmetry (roadmap 20)', () => {
  it('paints every copy and groups them', () => {
    const s: Session = { project: createProject({ width: 400, height: 400 }) };
    const pts = Array.from({ length: 10 }, (_, i) => ({ x: 220 + i * 5, y: 100 + (i % 2) }));
    const r = runTool(s, 'brush_path', { points: pts, symmetry: { mode: 'rotate', copies: 4 }, id: 'flower' });
    expect(textOf(r)).toMatch(/Painted 4 symmetric brush strokes, grouped as "flower"/);
    const group = s.project.objects.find((o) => o.id === 'flower')!;
    expect(group.isGroup).toBe(true);
    expect(s.project.objects.filter((o) => o.parentId === 'flower')).toHaveLength(4);
    expect(() => runTool(s, 'brush_path', { points: pts, symmetry: { mode: 'grid' } })).toThrow(/symmetry mode must be one of/);
    expect(() => runTool(s, 'brush_path', { points: pts, symmetry: { mode: 'rotate', copies: 40 } })).toThrow(/copies must be 2..24/);
  });
});

describe('mcp deco_fill (roadmap 20)', () => {
  it('fills the artboard and reports the copies', () => {
    const s: Session = { project: createProject({ width: 200, height: 200 }) };
    const r = runTool(s, 'deco_fill', { kind: 'grid', grid: { spacingX: 50, spacingY: 50 }, id: 'tiles' });
    expect(textOf(r)).toMatch(/Deco fill "tiles": 16 copies/);
    expect(s.project.objects.find((o) => o.id === 'tiles')!.isGroup).toBe(true);
    const v = runTool(s, 'deco_fill', { kind: 'vine', vine: { seed: 2 } });
    expect(textOf(v)).toMatch(/Deco fill "deco\d+": \d+ copies/);
    expect(() => runTool(s, 'deco_fill', { kind: 'zigzag' })).toThrow(/kind must be one of/);
  });
});
