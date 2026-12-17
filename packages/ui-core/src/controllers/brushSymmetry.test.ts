// Symmetry brush (roadmap 20): the Brush commits every mirrored / turned copy as one group.
import { store, selectActiveObjects } from '@savig/editor-state';
import { makeBrushToolController } from './brushTool';
import type { Point } from './coords';

const at = (p: Point) => (): Point => p;

beforeEach(() => {
  store.getState().newProject();
  store.getState().setBrushSymmetry({ mode: 'off', cx: null, cy: null });
});

function stroke(points: Point[]) {
  const c = makeBrushToolController(store);
  c.begin(points[0]);
  let d: string | null = null;
  for (const p of points.slice(1)) d = c.move(at(p)).d;
  c.end();
  return d ?? '';
}

describe('symmetry brush', () => {
  it('off: one stroke, no group (unchanged)', () => {
    stroke([{ x: 10, y: 10 }, { x: 40, y: 30 }, { x: 80, y: 20 }]);
    const objs = selectActiveObjects(store.getState());
    expect(objs).toHaveLength(1);
    expect(objs[0].isGroup).toBeFalsy();
  });

  it('mirror: preview shows both strokes, commit groups two copies mirrored across the centre', () => {
    store.getState().setBrushSymmetry({ mode: 'mirror', cx: 200, cy: 100 });
    const d = stroke([{ x: 210, y: 10 }, { x: 240, y: 30 }, { x: 280, y: 20 }]);
    expect(d.match(/M/g)).toHaveLength(2);
    const objs = selectActiveObjects(store.getState());
    const group = objs.find((o) => o.isGroup)!;
    expect(group.name).toBe('Symmetry');
    const members = objs.filter((o) => o.parentId === group.id);
    expect(members).toHaveLength(2);
    const xs = members.map((o) => o.base.x).sort((a, b) => a - b);
    // The copies' boxes sit either side of x = 200.
    expect(xs[0]).toBeLessThan(200);
    expect(xs[1]).toBeGreaterThanOrEqual(200);
    expect(store.getState().selectedObjectId).toBe(group.id);
    store.getState().undo();
    expect(selectActiveObjects(store.getState())).toHaveLength(0);
  });

  it('rotate: N copies; tapers bake each copy to an outline', () => {
    store.getState().setBrushSymmetry({ mode: 'rotate', copies: 5 });
    store.getState().setBrushTaperIn(0.2);
    stroke([{ x: 300, y: 100 }, { x: 320, y: 120 }, { x: 340, y: 110 }]);
    const s = store.getState();
    const members = selectActiveObjects(s).filter((o) => o.parentId);
    expect(members).toHaveLength(5);
    const asset = s.history.present.assets.find((a) => a.id === members[0].assetId);
    expect(asset?.kind === 'vector' && asset.style.fill).toBe('#000000');
    store.getState().setBrushTaperIn(0);
  });

  it('settings clamp copies and wrap the angle', () => {
    store.getState().setBrushSymmetry({ mode: 'kaleidoscope', copies: 99, angle: -90 });
    expect(store.getState().brushSymmetry).toMatchObject({ mode: 'kaleidoscope', copies: 24, angle: 270 });
    store.getState().setBrushSymmetry({ mode: 'bogus' as never });
    expect(store.getState().brushSymmetry.mode).toBe('kaleidoscope');
  });
});
