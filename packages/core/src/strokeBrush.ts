// Art / pattern brushes (roadmap 20, spec 2026-12-17-art-pattern-brushes-design), agent surface.
// Fail loud.
import { STROKE_BRUSH_MODES, applyStrokeBrush, isStrokeBrushMode } from '@savig/engine';
import type { Project, StrokeBrush } from '@savig/engine';

const REFUSALS: Record<string, string> = {
  'not-a-drawing': 'is not a shape or path',
  locked: 'is locked',
  'live-boolean': 'is a live boolean result',
  'no-stroke': 'has no stroke (give it one first)',
  'animated-shape': 'has an animated size',
  'bad-brush': 'needs a brush { symbol, mode }',
  'no-drawing': 'cannot use that brush: the symbol has nothing drawable in it',
  self: 'cannot use its own drawing as its brush',
};

export interface StrokeBrushInput {
  /** Library symbol (or drawing) id to draw along the stroke. */
  symbol: string;
  /** 'art' stretches one copy over the path; 'pattern' repeats copies. Default 'art'. */
  mode?: StrokeBrush['mode'];
  scale?: number;
  spacing?: number;
  flip?: boolean;
}

/** Draw drawing `id`'s stroke with a library symbol bent along its path (null clears). A rect or
 *  ellipse becomes a path first; `time` picks the frame its outline is taken from (default 0). */
export function setStrokeBrush(project: Project, id: string, brush: StrokeBrushInput | null, opts: { time?: number } = {}): Project {
  if (!project.objects.some((o) => o.id === id)) throw new Error(`savig/core: no object "${id}"`);
  let next: StrokeBrush | null = null;
  if (brush !== null) {
    if (!brush || typeof brush.symbol !== 'string') throw new Error('savig/core: a stroke brush needs `symbol`, a library symbol id');
    const asset = project.assets.find((a) => a.id === brush.symbol);
    if (!asset) throw new Error(`savig/core: no symbol "${brush.symbol}"`);
    if (asset.kind !== 'symbol' && asset.kind !== 'vector') throw new Error(`savig/core: "${brush.symbol}" is not a symbol or drawing`);
    const mode = brush.mode ?? 'art';
    if (!isStrokeBrushMode(mode)) throw new Error(`savig/core: brush mode must be one of ${STROKE_BRUSH_MODES.join(', ')}`);
    for (const k of ['scale', 'spacing'] as const) {
      const v = brush[k];
      if (v !== undefined && !Number.isFinite(v)) throw new Error(`savig/core: brush ${k} must be a number`);
    }
    if (brush.scale !== undefined && brush.scale <= 0) throw new Error('savig/core: brush scale must be above 0');
    if (brush.spacing !== undefined && brush.spacing < 0) throw new Error('savig/core: brush spacing must be 0 or more');
    next = {
      assetId: brush.symbol,
      mode,
      ...(brush.scale !== undefined ? { scale: brush.scale } : {}),
      ...(brush.spacing !== undefined ? { spacing: brush.spacing } : {}),
      ...(brush.flip ? { flip: true } : {}),
    };
  }
  const r = applyStrokeBrush(project.objects, project.assets, id, next, opts.time ?? 0);
  if ('refused' in r) throw new Error(`savig/core: "${id}" ${REFUSALS[r.refused]}`);
  return { ...project, objects: r.objects, assets: r.assets };
}
