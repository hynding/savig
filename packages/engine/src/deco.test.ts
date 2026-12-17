import { describe, expect, it } from 'vitest';
import { buildDecoFill, decoGrid, decoRandom, decoVine, isDecoKind } from './deco';
import { createProject, createSymbolAsset } from './project';

let n = 0;
const ids = () => `d${++n}`;

describe('deco generators', () => {
  it('grid covers the area row by row; brick shifts odd rows', () => {
    const g = decoGrid({ x: 0, y: 0, width: 100, height: 50 }, { spacingX: 25, spacingY: 25, pattern: 'grid' });
    expect(g).toHaveLength(8);
    expect(g[0]).toMatchObject({ x: 12.5, y: 12.5, rotation: 0, scale: 1 });
    const b = decoGrid({ x: 0, y: 0, width: 100, height: 50 }, { spacingX: 25, spacingY: 25, pattern: 'brick' });
    expect(b.filter((p) => p.y > 25)[0].x).toBe(25);
  });

  it('is seeded: same seed, same result; jitter scatters', () => {
    const area = { x: 0, y: 0, width: 200, height: 200 };
    const a = decoGrid(area, { spacingX: 20, spacingY: 20, pattern: 'grid', jitter: 0.5, seed: 7 });
    expect(decoGrid(area, { spacingX: 20, spacingY: 20, pattern: 'grid', jitter: 0.5, seed: 7 })).toEqual(a);
    expect(a.some((p) => p.rotation !== 0)).toBe(true);
    expect(decoRandom(3)()).toBe(decoRandom(3)());
  });

  it('a vine grows inside its area with leaves and a flower per stem', () => {
    const area = { x: 0, y: 0, width: 400, height: 400 };
    const v = decoVine(area, { seed: 5 });
    expect(v.stems.length).toBeGreaterThan(0);
    expect(v.flowers).toHaveLength(v.stems.length);
    expect(v.leaves.length).toBeGreaterThan(3);
    for (const s of v.stems) for (const nd of s.nodes) {
      expect(nd.anchor.x).toBeGreaterThanOrEqual(0);
      expect(nd.anchor.y).toBeLessThanOrEqual(400);
    }
    expect(decoVine(area, { seed: 5 })).toEqual(v);
    expect(decoVine(area, { seed: 5, flowers: false }).flowers).toHaveLength(0);
  });
});

describe('buildDecoFill', () => {
  it('a grid makes one tile symbol, instances in a group above them', () => {
    const r = buildDecoFill(createProject(), { kind: 'grid', area: { x: 0, y: 0, width: 60, height: 30 }, grid: { spacingX: 30, spacingY: 30 }, ids, zOrder: 10 });
    const group = r.objects.find((o) => o.isGroup)!;
    expect(group.name).toBe('Deco grid');
    expect(r.count).toBe(2);
    expect(r.assets.filter((a) => a.kind === 'symbol')).toHaveLength(1);
    const members = r.objects.filter((o) => o.parentId === group.id);
    expect(members.map((o) => o.zOrder)).toEqual([10, 11]);
    expect(group.zOrder).toBe(12);
  });

  it('uses a library symbol, keeps only what passes the test, and makes nothing when nothing passes', () => {
    const p = createProject();
    p.assets.push(createSymbolAsset({ id: 'star', name: 'Star' }));
    const r = buildDecoFill(p, { kind: 'brick', area: { x: 0, y: 0, width: 100, height: 100 }, symbolId: 'star', keep: (x) => x < 50, ids, zOrder: 0 });
    expect(r.assets).toHaveLength(0);
    expect(r.objects.filter((o) => !o.isGroup).every((o) => o.assetId === 'star' && o.base.x < 50)).toBe(true);
    const none = buildDecoFill(p, { kind: 'grid', area: { x: 0, y: 0, width: 100, height: 100 }, keep: () => false, ids, zOrder: 0 });
    expect(none).toMatchObject({ objects: [], assets: [], count: 0 });
    expect(() => buildDecoFill(p, { kind: 'grid', area: { x: 0, y: 0, width: 10, height: 10 }, symbolId: 'nope', ids, zOrder: 0 })).toThrow(/no symbol/);
  });

  it('a vine has stems, leaves and flowers', () => {
    const r = buildDecoFill(createProject(), { kind: 'vine', area: { x: 0, y: 0, width: 300, height: 300 }, vine: { seed: 2 }, ids, zOrder: 0 });
    const names = new Set(r.objects.map((o) => o.name));
    expect(names).toEqual(new Set(['Stem', 'Leaf', 'Flower', 'Deco vine']));
    expect(isDecoKind('vine')).toBe(true);
    expect(isDecoKind('spiral')).toBe(false);
  });
});
