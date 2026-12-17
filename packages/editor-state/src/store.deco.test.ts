// Roadmap 20: Deco fills in the store (one commit, one group, fills the artboard or a selection).
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';

const st = () => store.getState();

beforeEach(() => {
  st().newProject();
});

describe('decoFill', () => {
  it('fills the artboard with a grid as one undoable group', () => {
    const before = st().history.present.objects.length;
    const n = st().decoFill({ kind: 'grid', grid: { spacingX: 100, spacingY: 100 } });
    expect(n).toBeGreaterThan(4);
    const p = st().history.present;
    const group = p.objects.find((o) => o.id === st().selectedObjectId)!;
    expect(group.isGroup).toBe(true);
    expect(group.name).toBe('Deco grid');
    expect(p.objects.filter((o) => o.parentId === group.id)).toHaveLength(n);
    expect(p.assets.some((a) => a.name === 'Deco tile')).toBe(true);
    st().undo();
    expect(st().history.present.objects.length).toBe(before);
  });

  it('fills only the selected object, and asks for a selection when there is none', () => {
    expect(st().decoFill({ kind: 'brick', inSelection: true })).toBe(0);
    st().addVectorShape('rect', { x: 100, y: 100, width: 200, height: 120 });
    const n = st().decoFill({ kind: 'brick', inSelection: true, grid: { spacingX: 40, spacingY: 40 } });
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(30);
  });

  it('grows a vine with stems, leaves and flowers', () => {
    const n = st().decoFill({ kind: 'vine', vine: { seed: 3 } });
    expect(n).toBeGreaterThan(0);
    const p = st().history.present;
    const group = p.objects.find((o) => o.id === st().selectedObjectId)!;
    expect(group.name).toBe('Deco vine');
  });

  it('rejects a missing symbol without changing the document', () => {
    const before = st().history.present;
    expect(st().decoFill({ kind: 'grid', symbolId: 'nope' })).toBe(0);
    expect(st().history.present).toBe(before);
  });
});
