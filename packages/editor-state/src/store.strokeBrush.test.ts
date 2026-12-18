// Roadmap 20: art / pattern brushes in the store (one undo step, refusals toast).
import { describe, it, expect, beforeEach } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset, type PathData } from '@savig/engine';
import { store } from './store';

const st = () => store.getState();
const bar: PathData = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 20, y: 0 } }, { anchor: { x: 20, y: 6 } }, { anchor: { x: 0, y: 6 } }] };
const line: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] };

beforeEach(() => {
  const p = createProject();
  p.assets.push(
    createVectorAsset('path', { id: 'bar', path: bar, style: { fill: '#22aa22', stroke: 'none', strokeWidth: 0 } }),
    createSymbolAsset({ id: 'leaf', name: 'Leaf', objects: [createSceneObject('bar', { id: 'b' })], width: 20, height: 6 }),
    createVectorAsset('path', { id: 'va', path: line, style: { fill: 'none', stroke: '#000000', strokeWidth: 2 } }),
  );
  p.objects.push(createSceneObject('va', { id: 'o', base: { x: 50, y: 50, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 } }));
  st().setProject(p);
});

describe('setStrokeBrush', () => {
  it('puts a pattern brush on the selected path as one undo step', () => {
    st().selectObject('o');
    st().setStrokeBrush({ assetId: 'leaf', mode: 'pattern', spacing: 4 });
    const style = (st().history.present.assets.find((a) => a.id === 'va') as unknown as { style: Record<string, unknown> }).style;
    expect(style.strokeBrush).toEqual({ assetId: 'leaf', mode: 'pattern', spacing: 4 });
    st().undo();
    expect((st().history.present.assets.find((a) => a.id === 'va') as { style: object }).style).not.toHaveProperty('strokeBrush');
  });

  it('toasts instead of changing anything when refused', () => {
    st().selectObject(null);
    const before = st().history.present;
    st().setStrokeBrush({ assetId: 'leaf', mode: 'art' });
    st().selectObject('o');
    st().setStrokeBrush({ assetId: 'missing', mode: 'art' });
    expect(st().history.present).toBe(before);
  });
});
