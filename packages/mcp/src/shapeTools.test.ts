import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createVectorAsset, pathBounds } from '@savig/engine';
import type { VectorAsset } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const square = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }, { anchor: { x: 100, y: 100 } }, { anchor: { x: 0, y: 100 } }] };
const session = (): Session => {
  const a = createVectorAsset('path', { id: 'v', path: square, style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } });
  return { project: { ...createProject(), assets: [a], objects: [createSceneObject('v', { id: 'sq' })] } };
};
const asset = (s: Session) => s.project.assets.find((a) => a.id === 'v') as VectorAsset;

describe('shape tools (roadmap 19)', () => {
  it('smooth_shape smooths and straightens', () => {
    const s = session();
    expect(textOf(runTool(s, 'smooth_shape', { objectId: 'sq' }))).toContain('Smoothed "sq"');
    expect(asset(s).path!.nodes.some((n) => n.in || n.out)).toBe(true);
    runTool(s, 'smooth_shape', { objectId: 'sq', mode: 'straighten', recognizeShapes: false });
    expect(asset(s).path!.nodes.every((n) => !n.in && !n.out)).toBe(true);
  });

  it('expand_fill, optimize_shape and soften_edges', () => {
    const s = session();
    runTool(s, 'expand_fill', { objectId: 'sq', distance: 10 });
    expect(pathBounds(asset(s).path!).width).toBeCloseTo(120, 0);
    expect(runTool(s, 'optimize_shape', { objectId: 'sq', amount: 80 }).isError).toBeFalsy();
    const r = runTool(s, 'soften_edges', { objectId: 'sq', distance: 6, steps: 3 });
    expect(textOf(r)).toContain('3 bands');
    expect(s.project.objects).toHaveLength(4);
  });

  it('apply_stroke strokes; errors are reported', () => {
    const s = session();
    runTool(s, 'apply_stroke', { objectId: 'sq', color: '#00ff00', width: 4 });
    expect(asset(s).style).toMatchObject({ stroke: '#00ff00', strokeWidth: 4 });
    expect(() => runTool(s, 'expand_fill', { objectId: 'nope', distance: 2 })).toThrow(/no object/);
  });
});

describe('set_style strokeScale (roadmap 19)', () => {
  it('sets and clears the stroke scale mode', () => {
    const s = session();
    runTool(s, 'set_style', { objectId: 'sq', stroke: '#000', strokeWidth: 2, strokeScale: 'none' });
    expect(asset(s).style.strokeScale).toBe('none');
    runTool(s, 'set_style', { objectId: 'sq', strokeScale: 'normal' });
    expect(asset(s).style.strokeScale).toBeUndefined();
  });
});
