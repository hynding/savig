import { describe, expect, it } from 'vitest';
import { frameDrawingsInSpan } from './frameLayer';
import type { SceneObject } from './types';

const obj = (id: string, extra: Partial<SceneObject> = {}): SceneObject => ({
  id, name: id, assetId: 'a', zOrder: 0, anchorX: 0, anchorY: 0,
  base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {}, ...extra,
});

describe('frameDrawingsInSpan', () => {
  const layer = obj('L', { isGroup: true, assetId: '', frames: { keys: [{ id: 'k1', time: 0 }, { id: 'k2', time: 0.5 }, { id: 'k3', time: 1 }], end: 2 } });
  const objects = [
    layer,
    obj('d1', { parentId: 'L', frameKeyId: 'k1' }),
    obj('d2', { parentId: 'L', frameKeyId: 'k2' }),
    obj('g3', { parentId: 'L', frameKeyId: 'k3', isGroup: true, assetId: '' }),
    obj('d3', { parentId: 'g3' }),
    obj('loose'),
  ];

  it('collects the drawings whose key overlaps the span, including what is inside them', () => {
    expect([...frameDrawingsInSpan(objects, 0, 2)].sort()).toEqual(['d1', 'd2', 'd3', 'g3']);
    expect([...frameDrawingsInSpan(objects, 0.5, 1)]).toEqual(['d2']);
    expect([...frameDrawingsInSpan(objects, 0.4, 0.6)].sort()).toEqual(['d1', 'd2']);
    expect([...frameDrawingsInSpan(objects, 2, 3)]).toEqual([]);
  });
});
