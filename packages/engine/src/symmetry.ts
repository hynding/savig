// Symmetry brush (roadmap 20, spec 2026-12-17-symmetry-deco-design): the copies a brush stroke
// gets mirrored or turned about a centre. Pure geometry shared by the editor's Brush and the
// agents' brush tools: every copy is the same raw stroke under a rigid map, so smoothing, tapers
// and pressure treat each copy alike.

export type SymmetryMode = 'mirror' | 'rotate' | 'kaleidoscope';

export const SYMMETRY_MODES: readonly SymmetryMode[] = ['mirror', 'rotate', 'kaleidoscope'];
export const SYMMETRY_MIN_COPIES = 2;
export const SYMMETRY_MAX_COPIES = 24;

export interface SymmetryOptions {
  mode: SymmetryMode;
  /** The centre the copies turn about, and a point on the mirror line. */
  cx: number;
  cy: number;
  /** Rotate / kaleidoscope: how many copies go round (2..24, the drawn stroke included). Ignored by mirror. */
  copies?: number;
  /** Mirror / kaleidoscope: the mirror line's direction in degrees (90 = vertical, the default). */
  angle?: number;
}

export interface SymPoint {
  x: number;
  y: number;
}

/** True for a usable symmetry mode name. */
export function isSymmetryMode(v: unknown): v is SymmetryMode {
  return typeof v === 'string' && (SYMMETRY_MODES as readonly string[]).includes(v);
}

/** The whole number of turned copies `opts` asks for, clamped to 2..24. */
export function symmetryCopyCount(opts: SymmetryOptions): number {
  if (opts.mode === 'mirror') return 2;
  const n = Math.round(Number.isFinite(opts.copies) ? (opts.copies as number) : 6);
  const turns = Math.min(SYMMETRY_MAX_COPIES, Math.max(SYMMETRY_MIN_COPIES, n));
  return opts.mode === 'kaleidoscope' ? turns * 2 : turns;
}

type Map2 = (p: SymPoint) => SymPoint;

function rotateAbout(cx: number, cy: number, deg: number): Map2 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return (p) => ({ x: cx + c * (p.x - cx) - s * (p.y - cy), y: cy + s * (p.x - cx) + c * (p.y - cy) });
}

function mirrorAcross(cx: number, cy: number, deg: number): Map2 {
  // Reflect across the line through (cx, cy) with direction `deg`: R(2θ) applied to (x, −y) frame.
  const r = (2 * deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return (p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return { x: cx + c * dx + s * dy, y: cy + s * dx - c * dy };
  };
}

/** The maps that make every copy, the identity first. */
export function symmetryMaps(opts: SymmetryOptions): Map2[] {
  const { cx, cy } = opts;
  const angle = Number.isFinite(opts.angle) ? (opts.angle as number) : 90;
  const id: Map2 = (p) => ({ x: p.x, y: p.y });
  if (opts.mode === 'mirror') return [id, mirrorAcross(cx, cy, angle)];
  const turns = opts.mode === 'kaleidoscope' ? symmetryCopyCount(opts) / 2 : symmetryCopyCount(opts);
  const out: Map2[] = [];
  for (let i = 0; i < turns; i++) {
    const rot = i === 0 ? id : rotateAbout(cx, cy, (360 / turns) * i);
    out.push(rot);
    if (opts.mode === 'kaleidoscope') {
      const m = mirrorAcross(cx, cy, angle);
      out.push((p) => rot(m(p)));
    }
  }
  return out;
}

/** Every copy of a stroke's points (the drawn stroke first). Extra fields (pressure) ride along. */
export function symmetryStrokes<P extends SymPoint>(points: readonly P[], opts: SymmetryOptions): P[][] {
  return symmetryMaps(opts).map((m) => points.map((p) => ({ ...p, ...m(p) })));
}

/** The guide lines the editor draws for `opts` inside a w×h artboard: mirror lines and the
 *  spokes between rotated copies, each as [x1, y1, x2, y2] reaching past the artboard. */
export function symmetryGuideLines(opts: SymmetryOptions, w: number, h: number): [number, number, number, number][] {
  const reach = Math.hypot(w, h) * 2;
  const { cx, cy } = opts;
  const angle = Number.isFinite(opts.angle) ? (opts.angle as number) : 90;
  const line = (deg: number, both: boolean): [number, number, number, number] => {
    const r = (deg * Math.PI) / 180;
    const dx = Math.cos(r) * reach;
    const dy = Math.sin(r) * reach;
    return both ? [cx - dx, cy - dy, cx + dx, cy + dy] : [cx, cy, cx + dx, cy + dy];
  };
  if (opts.mode === 'mirror') return [line(angle, true)];
  const turns = opts.mode === 'kaleidoscope' ? symmetryCopyCount(opts) / 2 : symmetryCopyCount(opts);
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < turns; i++) {
    out.push(line((opts.mode === 'kaleidoscope' ? angle : -90) + (360 / turns) * i, opts.mode === 'kaleidoscope'));
  }
  return out;
}
