/** Painting for agents (roadmap 18): Brush tool strokes with the editor's brushes (taper and pen
 *  pressure bake to a filled outline exactly as in the editor) and bitmap fills. Fail loud. */
import {
  BUILTIN_BRUSHES,
  brushParams,
  brushSettingsOf,
  buildBrushWidthFn,
  findBrush,
  outlineStroke,
  pathBounds,
  pressureLookup,
  setBitmapFill,
  strokeToPath,
  swatchColor,
  isSymmetryMode,
  symmetryStrokes,
  SYMMETRY_MAX_COPIES,
  SYMMETRY_MIN_COPIES,
  SYMMETRY_MODES,
} from '@savig/engine';
import type { BitmapFill, BrushPreset, PathData, Project, SymmetryMode } from '@savig/engine';
import { addPath } from './build';
import { groupObjects } from './groups';

export interface BrushInput {
  /** The stroke as drawn, artboard coordinates; `pressure` 0..1 per point (default 0.5). */
  points: { x: number; y: number; pressure?: number }[];
  /** A brush by name or id (built-ins: Pen, Fineliner, Marker, Inker, Soft brush, Ribbon; or one of `library`). */
  brush?: string;
  /** Brushes besides the built-ins (e.g. the user's saved ones). */
  library?: BrushPreset[];
  /** Override the brush's settings. */
  size?: number;
  smoothing?: number;
  taperIn?: number;
  taperOut?: number;
  usePressure?: boolean;
  pressureSensitivity?: number;
  /** Ink color (hex, default #000000). */
  color?: string;
  id?: string;
  name?: string;
}

const inRange = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** Symmetry brush (roadmap 20): mirror or turn the stroke about a centre. `cx` / `cy` default to
 *  the artboard centre; `copies` (rotate / kaleidoscope, 2..24, default 6) counts the drawn stroke;
 *  `angle` is the mirror line in degrees (default 90 = vertical). */
export interface BrushSymmetryInput {
  mode: SymmetryMode;
  cx?: number;
  cy?: number;
  copies?: number;
  angle?: number;
}

/** Paint a brush stroke with every symmetric copy, grouped (named "Symmetry" unless `name` is
 *  given; `id` names the group). Returns the group id and the stroke ids, drawn copy first. */
export function brushSymmetric(
  project: Project,
  input: BrushInput & { symmetry: BrushSymmetryInput },
): { project: Project; id: string; ids: string[]; outline: boolean } {
  const sym = input.symmetry;
  if (!sym || !isSymmetryMode(sym.mode)) throw new Error(`savig/core: symmetry mode must be one of ${SYMMETRY_MODES.join(', ')}`);
  for (const k of ['cx', 'cy', 'angle'] as const) {
    if (sym[k] !== undefined && !Number.isFinite(sym[k])) throw new Error(`savig/core: symmetry ${k} must be a number`);
  }
  if (sym.copies !== undefined && !inRange(sym.copies, SYMMETRY_MIN_COPIES, SYMMETRY_MAX_COPIES)) {
    throw new Error(`savig/core: symmetry copies must be ${SYMMETRY_MIN_COPIES}..${SYMMETRY_MAX_COPIES}`);
  }
  if (input.id !== undefined && project.objects.some((o) => o.id === input.id)) throw new Error(`savig/core: id "${input.id}" is taken`);
  const opts = { mode: sym.mode, cx: sym.cx ?? project.meta.width / 2, cy: sym.cy ?? project.meta.height / 2, copies: sym.copies, angle: sym.angle };
  const ids: string[] = [];
  let outline = false;
  for (const points of symmetryStrokes(input.points, opts)) {
    const made = brushPath(project, { ...input, points, id: undefined, name: undefined });
    project = made.project;
    ids.push(made.id);
    outline = made.outline;
  }
  const grouped = groupObjects(project, ids, { ...(input.id ? { id: input.id } : {}), name: input.name ?? 'Symmetry' });
  return { project: grouped.project, id: grouped.id, ids, outline };
}

/** Add a brush stroke; returns its id and whether it baked to a filled outline. */
export function brushPath(project: Project, input: BrushInput): { project: Project; id: string; outline: boolean } {
  if (!Array.isArray(input.points) || input.points.length < 2) throw new Error('savig/core: brush needs at least two points');
  if (input.points.length > 20000) throw new Error('savig/core: brush takes at most 20000 points');
  for (const p of input.points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error('savig/core: brush points must be { x, y } numbers');
    if (p.pressure !== undefined && !inRange(p.pressure, 0, 1)) throw new Error('savig/core: brush pressure must be 0..1');
  }
  const base = input.brush !== undefined ? findBrush(input.brush, input.library ?? []) : BUILTIN_BRUSHES[0];
  if (!base) throw new Error(`savig/core: no brush "${input.brush}" (built-ins: ${BUILTIN_BRUSHES.map((b) => b.name).join(', ')})`);
  const st = { ...brushSettingsOf(base), pressureSensitivity: base.pressureSensitivity ?? 1 };
  const set = <K extends keyof typeof st>(k: K, v: unknown, lo: number, hi: number) => {
    if (v === undefined) return;
    if (!inRange(v, lo, hi)) throw new Error(`savig/core: brush ${String(k)} must be ${lo}..${hi} (got ${String(v)})`);
    st[k] = v as (typeof st)[K];
  };
  set('size', input.size, 0.1, 200);
  set('smoothing', input.smoothing, 0, 1);
  set('taperIn', input.taperIn, 0, 0.5);
  set('taperOut', input.taperOut, 0, 0.5);
  set('pressureSensitivity', input.pressureSensitivity, 0, 1);
  if (input.usePressure !== undefined) st.usePressure = !!input.usePressure;
  const color = input.color !== undefined ? swatchColor(input.color) : '#000000';
  if (!color) throw new Error(`savig/core: brush color must be a hex color like "#ff8800" (got "${input.color}")`);
  if (input.id !== undefined && project.objects.some((o) => o.id === input.id)) throw new Error(`savig/core: id "${input.id}" is taken`);

  const pts = input.points.map((p) => ({ x: p.x, y: p.y }));
  const path = strokeToPath(pts, brushParams(st.smoothing));
  if (path.nodes.length < 2) throw new Error('savig/core: brush needs at least two distinct points');
  if (st.taperIn === 0 && st.taperOut === 0 && !st.usePressure) {
    const made = addPath(project, { path, id: input.id, name: input.name, style: { fill: 'none', stroke: color, strokeWidth: st.size, strokeLinecap: 'round', strokeLinejoin: 'round' } });
    return { ...made, outline: false };
  }
  const widthFn = buildBrushWidthFn({
    size: st.size,
    taperIn: st.taperIn,
    taperOut: st.taperOut,
    pressureAtT: st.usePressure ? pressureLookup(pts, input.points.map((p) => p.pressure ?? 0.5)) : undefined,
    ...(st.usePressure && st.pressureSensitivity !== 1 ? { pressureSensitivity: st.pressureSensitivity } : {}),
  });
  const rings = outlineStroke(path, widthFn, 'round', 'round');
  if (rings.length === 0 || rings[0].nodes.length < 2) throw new Error('savig/core: the brush stroke outlined to nothing');
  const made = addPath(project, { path: rings[0], id: input.id, name: input.name, style: { fill: color, stroke: 'none', strokeWidth: 0 } });
  if (rings.length > 1) {
    // addPath moved rings[0]'s box to the local origin; the holes move by the same amount.
    const box = pathBounds(rings[0]);
    const shift = (r: PathData): PathData => ({ closed: r.closed, nodes: r.nodes.map((n) => ({ ...n, anchor: { x: n.anchor.x - box.x, y: n.anchor.y - box.y } })) });
    const assetId = made.project.objects.find((o) => o.id === made.id)!.assetId;
    made.project = { ...made.project, assets: made.project.assets.map((a) => (a.id === assetId && a.kind === 'vector' ? { ...a, compoundRings: rings.slice(1).map(shift) } : a)) };
  }
  return { ...made, outline: true };
}

/** Fill shape object `id` with library picture `fill.imageId` (null: back to its plain fill). */
export function setFillPicture(project: Project, id: string, fill: BitmapFill | null): Project {
  const obj = project.objects.find((o) => o.id === id);
  if (!obj) throw new Error(`savig/core: no object "${id}"`);
  const asset = project.assets.find((a) => a.id === obj.assetId);
  if (asset?.kind !== 'vector') throw new Error(`savig/core: "${id}" is not a shape or path`);
  if (fill && !project.assets.some((a) => a.id === fill.imageId && a.kind === 'image')) {
    const pics = project.assets.filter((a) => a.kind === 'image').map((a) => `"${a.id}" (${a.name})`);
    throw new Error(`savig/core: no picture "${fill.imageId}" in the library${pics.length ? `; pictures: ${pics.join(', ')}` : ''}`);
  }
  try {
    return setBitmapFill(project, asset.id, fill);
  } catch (e) {
    throw new Error(`savig/core: ${e instanceof Error ? e.message : String(e)}`);
  }
}
