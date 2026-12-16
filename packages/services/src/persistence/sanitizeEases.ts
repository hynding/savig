// Saved eases (roadmap 18, spec 2026-12-16-saved-eases-design): keep well-formed entries only, the
// first of each id and of each name (any case), at most MAX_SAVED_EASES. Absent stays absent.
import { isSavedEase, MAX_SAVED_EASES, type Project, type SavedEase } from '@savig/engine';

export function sanitizeEases(project: Project): Project {
  if (!('eases' in project)) return project;
  const raw: unknown = project.eases;
  const ids = new Set<string>();
  const names = new Set<string>();
  const kept: SavedEase[] = [];
  for (const e of Array.isArray(raw) ? raw : []) {
    if (!isSavedEase(e) || ids.has(e.id) || names.has(e.name.trim().toLowerCase())) continue;
    ids.add(e.id);
    names.add(e.name.trim().toLowerCase());
    kept.push({ id: e.id, name: e.name.trim(), easing: { type: 'cubicBezier', p1: e.easing.p1, p2: e.easing.p2, p3: e.easing.p3, p4: e.easing.p4 } });
    if (kept.length >= MAX_SAVED_EASES) break;
  }
  if (kept.length && JSON.stringify(kept) === JSON.stringify(raw)) return project;
  const out = { ...project };
  if (kept.length) out.eases = kept;
  else delete out.eases;
  return out;
}
