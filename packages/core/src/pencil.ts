/** Headless Pencil (roadmap 16): clean up a freehand polyline the way the editor's Pencil tool
 *  does (`pencilStroke`: ink / smooth / straighten with shape recognition) and add it as a
 *  stroked path object. Fail loud on bad input. */
import { PENCIL_MODES, pencilStroke, swatchColor } from '@savig/engine';
import type { PencilMode, PencilShape, Project } from '@savig/engine';
import { addPath } from './build';

export interface PencilInput {
  /** The freehand line, artboard coordinates (at least two distinct points). */
  points: { x: number; y: number }[];
  /** Default 'smooth'. */
  mode?: PencilMode;
  /** Fit tolerance in px (defaults: ink 0.75, smooth 3, straighten 6). */
  tolerance?: number;
  /** Straighten: snap loops to ovals, triangles and rectangles, and near-level lines level (default true). */
  recognizeShapes?: boolean;
  /** Stroke colour (hex, default #000000) and width (default 2). */
  stroke?: string;
  strokeWidth?: number;
  /** Fill for a closed result (default none). */
  fill?: string;
  id?: string;
  name?: string;
}

/** Add the cleaned-up stroke; returns its id, what it became, and its node count. */
export function pencilPath(project: Project, input: PencilInput): { project: Project; id: string; shape: PencilShape; nodes: number } {
  if (!Array.isArray(input.points) || input.points.length < 2) throw new Error('savig/core: pencil needs at least two points');
  for (const p of input.points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error('savig/core: pencil points must be { x, y } numbers');
  }
  if (input.points.length > 20000) throw new Error('savig/core: pencil takes at most 20000 points');
  const mode = input.mode ?? 'smooth';
  if (!PENCIL_MODES.includes(mode)) throw new Error(`savig/core: pencil mode must be one of ${PENCIL_MODES.join(', ')} (got "${String(mode)}")`);
  if (input.tolerance !== undefined && !(Number.isFinite(input.tolerance) && input.tolerance > 0)) {
    throw new Error('savig/core: pencil tolerance must be a positive number');
  }
  const stroke = input.stroke !== undefined ? swatchColor(input.stroke) : '#000000';
  if (!stroke) throw new Error(`savig/core: pencil stroke must be a hex color like "#ff8800" (got "${input.stroke}")`);
  const fill = input.fill !== undefined ? swatchColor(input.fill) : 'none';
  if (!fill) throw new Error(`savig/core: pencil fill must be a hex color (got "${input.fill}")`);
  const strokeWidth = input.strokeWidth ?? 2;
  if (!Number.isFinite(strokeWidth) || strokeWidth <= 0) throw new Error('savig/core: pencil strokeWidth must be a positive number');

  if (input.id !== undefined && (project.objects.some((o) => o.id === input.id) || project.assets.some((a) => a.id === `${input.id}-asset`))) {
    throw new Error(`savig/core: id "${input.id}" is taken`);
  }
  const r = pencilStroke(input.points, { mode, tolerance: input.tolerance, recognizeShapes: input.recognizeShapes });
  if (r.path.nodes.length < 2) throw new Error('savig/core: pencil needs at least two distinct points');
  const made = addPath(project, {
    path: r.path,
    id: input.id,
    name: input.name,
    style: { fill: r.path.closed ? fill : 'none', stroke, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round' },
  });
  return { ...made, shape: r.shape, nodes: r.path.nodes.length };
}
