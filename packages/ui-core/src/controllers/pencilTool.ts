// Framework-neutral Pencil controller (roadmap 16). Same shape as the brush controller: the raw
// samples live in a closure, `move` returns the live preview `d`, and `end` hands the polyline to
// the store, which cleans it up with `pencilStroke` in the chosen mode (ink / smooth / straighten).
import { pathToD } from '@savig/engine';
import type { Point } from '@savig/interaction';
import type { ControllerStore } from './store';
import type { GetPoint } from './coords';

export interface PencilMoveResult {
  consumed: boolean;
  /** The raw in-progress polyline to paint, or `null` to leave the overlay untouched this move. */
  d: string | null;
}

export function makePencilToolController(store: ControllerStore) {
  let points: Point[] | null = null;

  return {
    begin(start: Point): void {
      points = [start];
    },

    move(getPoint: GetPoint): PencilMoveResult {
      if (!points) return { consumed: false, d: null };
      const cur = getPoint();
      if (!cur) return { consumed: true, d: null };
      points.push(cur);
      return { consumed: true, d: pathToD({ nodes: points.map((p) => ({ anchor: p })), closed: false }) };
    },

    end(): { consumed: boolean } {
      if (!points) return { consumed: false };
      const pts = points;
      points = null;
      store.getState().addPencilStroke(pts);
      return { consumed: true };
    },
  };
}

export type PencilToolController = ReturnType<typeof makePencilToolController>;
