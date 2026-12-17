import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { brushSymmetric } from './painting';

describe('brushSymmetric', () => {
  it('mirrors about the artboard centre by default and names the group', () => {
    const p = createProject({ width: 200, height: 100 });
    const r = brushSymmetric(p, { points: [{ x: 120, y: 10 }, { x: 150, y: 40 }, { x: 170, y: 20 }], symmetry: { mode: 'mirror' } });
    expect(r.ids).toHaveLength(2);
    const group = r.project.objects.find((o) => o.id === r.id)!;
    expect(group.name).toBe('Symmetry');
    const xs = r.ids.map((id) => r.project.objects.find((o) => o.id === id)!.base.x);
    expect(xs[0]).toBeGreaterThanOrEqual(100);
    expect(xs[1]).toBeLessThan(100);
  });

  it('kaleidoscope doubles the copies; bad input fails loud', () => {
    const r = brushSymmetric(createProject(), { points: [{ x: 10, y: 10 }, { x: 40, y: 30 }], symmetry: { mode: 'kaleidoscope', copies: 3, cx: 0, cy: 0 } });
    expect(r.ids).toHaveLength(6);
    expect(() => brushSymmetric(createProject(), { points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], symmetry: { mode: 'mirror', cx: Number.NaN } })).toThrow(/cx must be a number/);
  });
});
