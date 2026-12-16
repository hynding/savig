// Stroke scale modes (roadmap 19, spec 2026-12-16-stroke-scale-design): an unknown mode is
// dropped, so the stroke scales normally. Absent stays absent.
import { STROKE_SCALE_MODES, type Asset, type Project, type StrokeScaleMode } from '@savig/engine';

export function sanitizeStrokeScale(project: Project): Project {
  const has = (a: Asset) => a?.kind === 'vector' && !!a.style && typeof a.style === 'object' && 'strokeScale' in a.style;
  if (!Array.isArray(project.assets) || !project.assets.some(has)) return project;
  const assets = project.assets.map((a): Asset => {
    if (!has(a) || a.kind !== 'vector') return a;
    if (STROKE_SCALE_MODES.includes(a.style.strokeScale as StrokeScaleMode)) return a;
    const style = { ...a.style };
    delete style.strokeScale;
    return { ...a, style };
  });
  return assets.every((a, i) => a === project.assets[i]) ? project : { ...project, assets };
}
