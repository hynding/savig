import { isStrokeBrushMode } from '@savig/engine';
import type { Project, StrokeBrush, VectorStyle } from '@savig/engine';

// Art / pattern brushes (roadmap 20): load-time check. A vector asset's `style.strokeBrush` is
// kept only on a path with a string `assetId` and a known `mode`; `scale` (0.01..100), `spacing`
// (0..10000 px) and `flip` are kept when usable and dropped otherwise. A brush whose drawing is
// missing stays (it draws as the plain stroke; validate warns).
function withoutBrush({ strokeBrush: _strokeBrush, ...rest }: VectorStyle): VectorStyle {
  return rest;
}

function cleanBrush(raw: unknown): StrokeBrush | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const b = raw as Record<string, unknown>;
  if (typeof b.assetId !== 'string' || !b.assetId || !isStrokeBrushMode(b.mode)) return undefined;
  const out: StrokeBrush = { assetId: b.assetId, mode: b.mode };
  if (typeof b.scale === 'number' && Number.isFinite(b.scale) && b.scale > 0) out.scale = Math.min(100, Math.max(0.01, b.scale));
  if (typeof b.spacing === 'number' && Number.isFinite(b.spacing)) out.spacing = Math.min(10000, Math.max(0, b.spacing));
  if (b.flip === true) out.flip = true;
  return out;
}

export function sanitizeStrokeBrush(project: Project): Project {
  if (!Array.isArray(project.assets)) return project;
  let changed = false;
  const assets = project.assets.map((a) => {
    if (a.kind !== 'vector' || !a.style || !('strokeBrush' in a.style)) return a;
    const brush = a.shapeType === 'path' ? cleanBrush(a.style.strokeBrush) : undefined;
    const style: VectorStyle = brush ? { ...withoutBrush(a.style), strokeBrush: brush } : withoutBrush(a.style);
    if (JSON.stringify(style) === JSON.stringify(a.style)) return a;
    changed = true;
    return { ...a, style };
  });
  return changed ? { ...project, assets } : project;
}
