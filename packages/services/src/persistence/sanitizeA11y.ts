import { cleanAccessibility, type Project, type SceneObject } from '@savig/engine';
import { sanitizeAllObjects } from './sanitizeMasks';

// Accessible published HTML (roadmap 19, spec 2026-12-16-accessible-html-design): load-time check.
// `a11y` keeps only a trimmed name and description (capped), a whole tab index 1..9999 and a
// literal `hidden: true`; nothing usable drops the field.
const MAX_TEXT = 2000;

function sanitizeObjectA11y(o: SceneObject): SceneObject {
  if (!('a11y' in o)) return o;
  const raw = (o as { a11y?: unknown }).a11y;
  const cleaned = raw && typeof raw === 'object' && !Array.isArray(raw) ? cleanAccessibility(raw as SceneObject['a11y']) : null;
  if (cleaned?.name) cleaned.name = cleaned.name.slice(0, MAX_TEXT);
  if (cleaned?.description) cleaned.description = cleaned.description.slice(0, MAX_TEXT);
  if (cleaned && JSON.stringify(cleaned) === JSON.stringify(raw)) return o;
  const out = { ...o };
  if (cleaned) out.a11y = cleaned;
  else delete out.a11y;
  return out;
}

export function sanitizeA11y(project: Project): Project {
  return sanitizeAllObjects(project, sanitizeObjectA11y);
}
