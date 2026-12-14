// Unit tests for `makePencilToolController` against the real vanilla store.
import { store } from '@savig/editor-state';
import { makePencilToolController } from './pencilTool';
import type { Point } from './coords';

const at =
  (p: Point | null) =>
  (): Point | null =>
    p;

beforeEach(() => {
  store.getState().newProject();
  store.getState().setActiveTool('pencil');
});

describe('makePencilToolController', () => {
  it('ignores moves and releases without a press', () => {
    const c = makePencilToolController(store);
    expect(c.move(at({ x: 1, y: 1 }))).toEqual({ consumed: false, d: null });
    expect(c.end()).toEqual({ consumed: false });
  });

  it('previews the raw line, then commits the cleaned-up stroke on release', () => {
    const c = makePencilToolController(store);
    c.begin({ x: 0, y: 0 });
    const r = c.move(at({ x: 50, y: 2 }));
    expect(r.consumed).toBe(true);
    expect(r.d).toMatch(/^M/);
    expect(c.move(at(null))).toEqual({ consumed: true, d: null });
    c.move(at({ x: 100, y: 0 }));
    expect(c.end()).toEqual({ consumed: true });
    expect(store.getState().history.present.objects).toHaveLength(1);
    expect(store.getState().activeTool).toBe('pencil');
    // A second release with no new press does nothing.
    expect(c.end()).toEqual({ consumed: false });
  });
});
