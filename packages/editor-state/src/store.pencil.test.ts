import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';

beforeEach(() => store.getState().newProject());

const project = () => store.getState().history.present;

function loop(cx: number, cy: number, r: number, n = 60): { x: number; y: number }[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: cx + Math.cos(a) * r + Math.sin(i * 7.1) * 0.8, y: cy + Math.sin(a) * r + Math.cos(i * 3.3) * 0.8 };
  });
}

describe('pencil', () => {
  it('clamps and validates options', () => {
    const s = store.getState();
    expect(s.pencilMode).toBe('smooth');
    s.setPencilMode('straighten');
    s.setPencilMode('bogus' as never);
    s.setPencilWidth(1000);
    s.setPencilColor('#AbC');
    s.setPencilColor('red');
    expect(store.getState()).toMatchObject({ pencilMode: 'straighten', pencilWidth: 100, pencilColor: '#aabbcc' });
    store.getState().setPencilWidth(0);
    expect(store.getState().pencilWidth).toBe(0.25);
  });

  it('adds a stroked path in the pencil style, keeps the pencil, and is one labelled undo step', () => {
    const s = store.getState();
    s.setActiveTool('pencil');
    s.setPencilWidth(3);
    s.setPencilColor('#ff0000');
    s.addPencilStroke(Array.from({ length: 30 }, (_, i) => ({ x: 100 + i * 5, y: 200 + Math.sin(i / 4) * 30 })));
    const st = store.getState();
    expect(project().objects).toHaveLength(1);
    const asset = project().assets[0];
    expect(asset.kind).toBe('vector');
    if (asset.kind !== 'vector') return;
    expect(asset.shapeType).toBe('path');
    expect(asset.style).toMatchObject({ fill: 'none', stroke: '#ff0000', strokeWidth: 3, strokeLinecap: 'round' });
    expect(asset.path!.nodes[0].out).toBeDefined(); // smooth = Béziers
    expect(st.activeTool).toBe('pencil');
    expect(st.selectedObjectId).toBe(project().objects[0].id);
    expect(st.historyLabels.present).toBe('Draw pencil stroke');
    st.undo();
    expect(project().objects).toHaveLength(0);
  });

  it('straighten mode turns a loop into an ellipse path', () => {
    store.getState().setPencilMode('straighten');
    store.getState().addPencilStroke(loop(300, 200, 80));
    const asset = project().assets[0];
    if (asset.kind !== 'vector') throw new Error('expected vector');
    expect(asset.path!.closed).toBe(true);
    expect(asset.path!.nodes).toHaveLength(4);
    const obj = project().objects[0];
    expect(obj.base.x).toBeCloseTo(220, -1);
    expect(obj.base.y).toBeCloseTo(120, -1);
  });

  it('ignores a click without a drag', () => {
    store.getState().addPencilStroke([{ x: 5, y: 5 }]);
    store.getState().addPencilStroke([{ x: 5, y: 5 }, { x: 5, y: 5 }]);
    expect(project().objects).toHaveLength(0);
  });
});
