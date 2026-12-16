import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createVectorAsset, pathBounds } from '@savig/engine';
import type { Project, VectorAsset } from '@savig/engine';
import { applyStroke, expandFill, optimizeShape, smoothShape, softenFillEdges, straightenShape } from './shape';

const square = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }, { anchor: { x: 100, y: 100 } }, { anchor: { x: 0, y: 100 } }] };
const base = (): Project => ({
  ...createProject(),
  assets: [createVectorAsset('path', { id: 'v', path: square, style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } })],
  objects: [createSceneObject('v', { id: 'sq', locked: true })],
});
const asset = (p: Project) => p.assets.find((a) => a.id === 'v') as VectorAsset;

describe('shape builders (roadmap 19)', () => {
  it('smooth, straighten, optimize and expand', () => {
    let p = smoothShape(base(), 'sq');
    expect(asset(p).path!.nodes.some((n) => n.in)).toBe(true);
    p = straightenShape(p, 'sq', 1, false);
    expect(asset(p).path!.nodes.every((n) => !n.in && !n.out)).toBe(true);
    p = optimizeShape(p, 'sq', 50);
    p = expandFill(p, 'sq', -10);
    expect(pathBounds(asset(p).path!).width).toBeLessThan(90);
    expect(expandFill(p, 'sq', -500)).toBe(p);
  });

  it('throws for things that are not paths', () => {
    const p = { ...base(), assets: [createVectorAsset('rect', { id: 'v' })] };
    expect(() => smoothShape(p, 'sq')).toThrow(/not a path/);
    expect(() => smoothShape(p, 'missing')).toThrow(/no object/);
  });

  it('soften returns band ids; applyStroke ignores editor locks and keeps them', () => {
    const r = softenFillEdges(base(), 'sq', { distance: 4, steps: 2 });
    expect(r.bandIds).toHaveLength(2);
    const p = applyStroke(base(), 'sq', { color: '#123456', width: 2 });
    expect(asset(p).style.stroke).toBe('#123456');
    expect(p.objects[0].locked).toBe(true);
  });
});
