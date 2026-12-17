import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { decoFill } from './deco';
import { addRect } from './index';

describe('decoFill (core)', () => {
  it('fills the artboard reproducibly and names the group', () => {
    const p = createProject({ width: 200, height: 200 });
    const a = decoFill(p, { kind: 'grid', grid: { spacingX: 50, spacingY: 50 }, id: 'tiles', name: 'Tiles' });
    const b = decoFill(p, { kind: 'grid', grid: { spacingX: 50, spacingY: 50 }, id: 'tiles', name: 'Tiles' });
    expect(a.project).toEqual(b.project);
    expect(a.id).toBe('tiles');
    const group = a.project.objects.find((o) => o.id === 'tiles')!;
    expect(group.name).toBe('Tiles');
    expect(a.project.objects.filter((o) => o.parentId === 'tiles')).toHaveLength(a.count);
    expect(a.count).toBe(16);
  });

  it('fills a box or an object; bad input fails loud', () => {
    const p = createProject({ width: 400, height: 400 });
    const small = decoFill(p, { kind: 'brick', area: { x: 0, y: 0, width: 100, height: 100 }, grid: { spacingX: 25, spacingY: 25 } });
    expect(small.count).toBeGreaterThan(0);
    expect(() => decoFill(p, { kind: 'hex' as never })).toThrow(/kind must be one of/);
    expect(() => decoFill(p, { kind: 'grid', grid: { spacingX: 0 } })).toThrow(/spacingX/);
    expect(() => decoFill(p, { kind: 'grid', symbolId: 'nope' })).toThrow(/no symbol "nope"/);
    expect(() => decoFill(p, { kind: 'grid', inObject: 'ghost' })).toThrow(/no object "ghost"/);
    expect(() => decoFill(p, { kind: 'grid', area: { x: 0, y: 0, width: 0, height: 5 } })).toThrow(/positive size/);
    const withRect = addRect(p, { id: 'box', x: 100, y: 100, width: 100, height: 100 } as never);
    const inBox = decoFill(withRect.project, { kind: 'grid', inObject: 'box', grid: { spacingX: 25, spacingY: 25 } });
    expect(inBox.count).toBe(16);
  });

  it('grows a vine with the same seed the same way', () => {
    const p = createProject({ width: 300, height: 300 });
    const a = decoFill(p, { kind: 'vine', vine: { seed: 7 } });
    const b = decoFill(p, { kind: 'vine', vine: { seed: 7 } });
    expect(a.count).toBe(b.count);
    expect(a.count).toBeGreaterThan(0);
  });
});
