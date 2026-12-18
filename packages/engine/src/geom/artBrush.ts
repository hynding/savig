// Art and pattern brushes (roadmap 20, spec 2026-12-17-art-pattern-brushes-design): a stroke
// draws a library drawing bent along its path instead of a plain line. 'art' stretches one copy
// over the whole path; 'pattern' repeats copies end to end (stretched a little so whole tiles
// fit). The drawing keeps its own colours. Pure geometry, shared by every renderer.
import type { Asset, PathData, PathPoint, Project, SceneObject, StrokeBrush, SymbolAsset, VectorAsset, VectorStyle } from '../types';
import { flattenPath, type Flattened } from './arcLength';
import { objectPointToWorld } from './boolean';
import { warpSource } from './warp';
import { pathBounds } from '../path';
import { resolveAnchor, sampleObject } from '../sample';
import { fmt } from '../transform';
import { escapeAttr as esc } from '../svgAttr';

export const STROKE_BRUSH_MODES = ['art', 'pattern'] as const;
export type StrokeBrushMode = (typeof STROKE_BRUSH_MODES)[number];
/** Most copies a pattern brush lays down along one path. */
export const PATTERN_MAX_TILES = 400;

/** One shape of the brush drawing: a polyline in the drawing's space plus its paint. */
export interface BrushPiece {
  pts: PathPoint[];
  closed: boolean;
  fill: string;
  stroke: string;
  strokeWidth: number;
}

/** A brush drawing ready to bend: its shapes and their bounds. */
export interface BrushSource {
  pieces: BrushPiece[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function isStrokeBrushMode(v: unknown): v is StrokeBrushMode {
  return typeof v === 'string' && (STROKE_BRUSH_MODES as readonly string[]).includes(v);
}

/** True when a style draws with a brush (an art or pattern stroke). */
export function hasStrokeBrush(style: VectorStyle): style is VectorStyle & { strokeBrush: StrokeBrush } {
  return !!style.strokeBrush && typeof style.strokeBrush.assetId === 'string';
}

// Split each straight run so a bent copy follows the curve: at most `step` drawing units apart.
function densify(pts: PathPoint[], closed: boolean, step: number): PathPoint[] {
  if (pts.length < 2) return pts.slice();
  const out: PathPoint[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const parts = Math.min(64, Math.max(1, Math.ceil(len / step)));
    for (let k = 0; k < parts; k++) out.push({ x: a.x + ((b.x - a.x) * k) / parts, y: a.y + ((b.y - a.y) * k) / parts });
  }
  if (!closed) out.push({ ...pts[pts.length - 1] });
  return out;
}

const paintOf = (v: string | undefined, gradient: unknown): string => (v && v !== 'none' ? v : gradient ? '#000000' : 'none');

/** The drawing a brush bends: every vector shape of library symbol (or drawing) `assetId`, at
 *  its first frame, in the symbol's own space. Null when the asset is missing or holds nothing
 *  drawable. Gradients and bitmap fills paint as their plain colour. */
export function brushSource(assets: readonly Asset[], assetId: string): BrushSource | null {
  // Assets are immutable and any edit makes a new list, so the list identifies a version.
  let byId = sourceCache.get(assets);
  if (!byId) {
    byId = new Map();
    sourceCache.set(assets, byId);
  }
  if (byId.has(assetId)) return byId.get(assetId)!;
  const made = buildSource(assets, assetId);
  byId.set(assetId, made);
  return made;
}

const sourceCache = new WeakMap<readonly Asset[], Map<string, BrushSource | null>>();

function buildSource(assets: readonly Asset[], assetId: string): BrushSource | null {
  const asset = assets.find((a) => a.id === assetId);
  if (!asset) return null;
  let objects: SceneObject[];
  if (asset.kind === 'symbol') objects = (asset as SymbolAsset).objects;
  else if (asset.kind === 'vector') objects = [{ id: '__brush', name: '', assetId, zOrder: 0, anchorMode: 'absolute', anchorX: 0, anchorY: 0, base: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 }, tracks: {} } as SceneObject];
  else return null;
  const project = { objects, assets } as unknown as Project;
  const raw: BrushPiece[] = [];
  for (const obj of [...objects].sort((a, b) => a.zOrder - b.zOrder)) {
    if (obj.isGroup || obj.hidden) continue;
    const va = assets.find((a) => a.id === obj.assetId);
    if (!va || va.kind !== 'vector') continue;
    const v = va as VectorAsset;
    const fill = paintOf(v.style.fill, v.style.fillGradient);
    const stroke = v.style.strokeWidth > 0 ? paintOf(v.style.stroke, v.style.strokeGradient) : 'none';
    if (fill === 'none' && stroke === 'none') continue;
    const src = warpSource(obj, v, 0);
    const state = sampleObject(obj, 0, v.primitive);
    const box = v.shapeType === 'path' ? pathBounds(src.path) : undefined;
    const { anchorX, anchorY } = resolveAnchor(obj, state, v.shapeType, box);
    for (const ring of [src.path, ...src.rings]) {
      const flat = flattenPath(ring);
      if (flat.pts.length < 2) continue;
      let pts = flat.pts.map((p) => objectPointToWorld(project, obj, anchorX, anchorY, p, 0));
      // A closed ring repeats its first point at the end; drop it (Z closes it).
      if (ring.closed && pts.length > 2) pts = pts.slice(0, -1);
      raw.push({ pts, closed: ring.closed, fill: ring.closed ? fill : 'none', stroke, strokeWidth: v.style.strokeWidth * Math.sqrt(Math.abs(state.scaleX * state.scaleY)) });
    }
  }
  if (raw.length === 0) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of raw) for (const q of p.pts) {
    minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
    minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
  }
  if (!(maxX - minX > 1e-6)) return null;
  const step = Math.max(0.5, (maxX - minX) / 48);
  return { pieces: raw.map((p) => ({ ...p, pts: densify(p.pts, p.closed, step) })), minX, maxX, minY, maxY };
}

// Position and unit normal at arc length s along a flattened path (clamped, extended straight
// past either end). The tangent spans a short window so corners bend smoothly.
function frameAt(flat: Flattened, s: number, win: number): { x: number; y: number; nx: number; ny: number } {
  const { total } = flat;
  const at = (t: number) => pointOn(flat, Math.min(total, Math.max(0, t)));
  const a = at(s - win);
  const b = at(s + win);
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  const base = at(s);
  // Past the ends: slide along the end tangent.
  const over = s < 0 ? s : s > total ? s - total : 0;
  return { x: base.x + dx * over, y: base.y + dy * over, nx: -dy, ny: dx };
}

function pointOn(flat: Flattened, target: number): PathPoint {
  const { pts, cum } = flat;
  if (pts.length === 1) return pts[0];
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const seg = cum[lo] - cum[lo - 1];
  const t = seg === 0 ? 0 : (target - cum[lo - 1]) / seg;
  const a = pts[lo - 1];
  const b = pts[lo];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** A bent copy of the brush along `path`: one SVG `d` per brush piece (in order), the same
 *  vertex count every frame so animated paths interpolate. Empty when the path is too short. */
export function brushStrokeDs(path: PathData, brush: StrokeBrush, source: BrushSource): string[] {
  const flat = flattenPath(path);
  if (flat.total <= 1e-6 || flat.pts.length < 2) return source.pieces.map(() => '');
  const scale = brush.scale !== undefined && Number.isFinite(brush.scale) && brush.scale > 0 ? brush.scale : 1;
  const w = source.maxX - source.minX;
  const midY = (source.minY + source.maxY) / 2;
  const flip = brush.flip ? -1 : 1;
  const L = flat.total;
  // Where drawing x lands along the path (arc length), per tile.
  let tiles: { start: number; stretch: number }[];
  if (brush.mode === 'pattern') {
    const spacing = brush.spacing !== undefined && Number.isFinite(brush.spacing) ? Math.max(0, brush.spacing) : 0;
    const tileLen = w * scale + spacing;
    const n = Math.min(PATTERN_MAX_TILES, Math.max(1, Math.round(L / tileLen)));
    const fit = L / n / tileLen;
    tiles = Array.from({ length: n }, (_, i) => ({ start: (i * L) / n, stretch: scale * fit }));
  } else {
    tiles = [{ start: 0, stretch: L / w }];
  }
  const win = Math.max(1, Math.min(L / 40, 6));
  return source.pieces.map((piece) => {
    const parts: string[] = [];
    for (const tile of tiles) {
      piece.pts.forEach((p, i) => {
        const s = tile.start + (p.x - source.minX) * tile.stretch;
        const v = (p.y - midY) * scale * flip;
        const f = frameAt(flat, s, win);
        parts.push(`${i === 0 ? 'M' : 'L'}${fmt(f.x + f.nx * v)} ${fmt(f.y + f.ny * v)}`);
      });
      if (piece.closed) parts.push('Z');
    }
    return parts.join(' ');
  });
}

/** The SVG markup of a brushed stroke: a `<g data-savig-brush>` of one path per brush piece. */
export function brushStrokeSvg(path: PathData, brush: StrokeBrush, source: BrushSource, compoundRings?: PathData[]): string {
  const ds = brushStrokeDs(path, brush, source);
  // Compound rings (holes) each get their own bent copy, appended to the same piece paths.
  if (compoundRings) {
    for (const ring of compoundRings) {
      const more = brushStrokeDs(ring, brush, source);
      more.forEach((d, i) => {
        if (d) ds[i] = ds[i] ? `${ds[i]} ${d}` : d;
      });
    }
  }
  const scale = brush.scale !== undefined && Number.isFinite(brush.scale) && brush.scale > 0 ? brush.scale : 1;
  const kids = source.pieces.map((p, i) => {
    const strokeAttrs = p.stroke !== 'none' ? ` stroke="${esc(p.stroke)}" stroke-width="${fmt(p.strokeWidth * scale)}" stroke-linejoin="round" stroke-linecap="round"` : ' stroke="none"';
    return `<path d="${esc(ds[i])}" fill="${esc(p.fill)}"${strokeAttrs}/>`;
  });
  return `<g data-savig-brush="">${kids.join('')}</g>`;
}
