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
} from '@savig/engine';
import type { BitmapFill, BrushPreset, PathData, Project } from '@savig/engine';
import { addPath } from './build';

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
