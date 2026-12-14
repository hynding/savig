import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { pencilPath } from './pencil';
import { validateProject } from './validate';
import { describeProject } from './describe';

const loop = Array.from({ length: 61 }, (_, i) => {
  const a = (i / 60) * Math.PI * 2;
  return { x: 200 + Math.cos(a) * 50 + Math.sin(i * 5) * 0.7, y: 150 + Math.sin(a) * 50 };
});

describe('pencilPath', () => {
  it('straightens a loop into a circle path with the given style', () => {
    const r = pencilPath(createProject(), { points: loop, mode: 'straighten', stroke: '#F00', strokeWidth: 3, fill: '#00ff00', id: 'ring' });
    expect(r.shape).toBe('circle');
    expect(r.nodes).toBe(4);
    const asset = r.project.assets.find((a) => a.id === 'ring-asset')!;
    if (asset.kind !== 'vector') throw new Error('vector expected');
    expect(asset.style).toMatchObject({ stroke: '#ff0000', strokeWidth: 3, fill: '#00ff00', strokeLinecap: 'round' });
    expect(asset.path!.closed).toBe(true);
    expect(validateProject(r.project).filter((i) => i.severity === 'error')).toEqual([]);
    expect(describeProject(r.project)).toContain('ring');
  });

  it('smooths by default, and an open stroke ignores the fill', () => {
    const pts = Array.from({ length: 40 }, (_, i) => ({ x: i * 5, y: Math.sin(i / 5) * 20 }));
    const r = pencilPath(createProject(), { points: pts, fill: '#00ff00' });
    expect(r.shape).toBe('curve');
    const asset = r.project.assets[0];
    if (asset.kind !== 'vector') throw new Error('vector expected');
    expect(asset.style.fill).toBe('none');
    expect(asset.style.stroke).toBe('#000000');
  });

  it('fails loud on bad input', () => {
    const p = createProject();
    expect(() => pencilPath(p, { points: [{ x: 0, y: 0 }] })).toThrow(/two points/);
    expect(() => pencilPath(p, { points: [{ x: 0, y: 0 }, { x: 0, y: 0 }] })).toThrow(/distinct/);
    expect(() => pencilPath(p, { points: [{ x: 0, y: 0 }, { x: NaN, y: 1 }] })).toThrow(/numbers/);
    expect(() => pencilPath(p, { points: loop, mode: 'crayon' as never })).toThrow(/mode/);
    expect(() => pencilPath(p, { points: loop, tolerance: -1 })).toThrow(/tolerance/);
    expect(() => pencilPath(p, { points: loop, stroke: 'red' })).toThrow(/hex/);
    const once = pencilPath(p, { points: loop, id: 'a' });
    expect(() => pencilPath(once.project, { points: loop, id: 'a' })).toThrow(/taken/);
  });
});
