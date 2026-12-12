import { normalizeMarkers, normalizeNotes, normalizeTags, type Project, type SceneObject, type TimeMarker } from '@savig/engine';
import { sanitizeAllObjects } from './sanitizeMasks';

// Notes, tags and markers (roadmap 15 slice 7): load-time check. Notes must be a string (capped),
// tags a list of short strings (trimmed, de-duplicated), markers { id, time, label } with a finite
// non-negative time. Anything malformed is dropped; a field left empty is removed, so the stored
// document matches one that never had it.
type Holder = { notes?: string; tags?: string[]; markers?: TimeMarker[] };

function clean<T extends Holder>(o: T, withMarkers: boolean): T {
  const has = 'notes' in o || 'tags' in o || (withMarkers && 'markers' in o);
  if (!has) return o;
  const out = { ...o };
  if ('notes' in o) {
    const n = normalizeNotes(o.notes);
    if (n === undefined) delete out.notes;
    else out.notes = n;
  }
  if ('tags' in o) {
    const t = normalizeTags(o.tags);
    if (t === undefined) delete out.tags;
    else out.tags = t;
  }
  if (withMarkers && 'markers' in o) {
    const m = normalizeMarkers(o.markers);
    if (m === undefined) delete out.markers;
    else out.markers = m;
  }
  return out;
}

export function sanitizeNotes(project: Project): Project {
  let out = sanitizeAllObjects(project, (o: SceneObject) => clean(o, false));
  out = clean(out, true);
  if (Array.isArray(out.scenes) && out.scenes.some((sc) => sc && ('notes' in sc || 'tags' in sc || 'markers' in sc))) {
    out = { ...out, scenes: out.scenes.map((sc) => (sc ? clean(sc, true) : sc)) };
  }
  return out;
}
