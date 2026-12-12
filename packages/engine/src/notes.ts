// Notes, tags and timeline markers (roadmap 15 slice 7, spec 2026-12-12-agent-tooling): authoring
// metadata for people and agents. Objects, scenes and the document carry free-text `notes` and
// short `tags`; a scene's timeline (or a single-scene project's) carries named `markers`. None of
// it draws, and exports leave it out (`stripAuthoringNotes`). Absent = none (parity).
import type { Project, Scene } from './types';

export interface TimeMarker {
  id: string;
  /** Seconds on the scene's own clock. */
  time: number;
  label: string;
}

export interface NotesFields {
  notes?: string;
  tags?: string[];
}

export const NOTES_MAX = 10_000;
export const TAGS_MAX = 32;
export const TAG_MAX_LENGTH = 48;
export const MARKER_LABEL_MAX = 64;
export const MARKERS_MAX = 500;

/** A notes string as stored: capped; blank means none. */
export function normalizeNotes(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.length > NOTES_MAX ? raw.slice(0, NOTES_MAX) : raw;
  return s.trim() ? s : undefined;
}

/** Tags as stored: trimmed, inner whitespace collapsed, capped, no blanks, no case-insensitive
 *  repeats (the first spelling wins), at most TAGS_MAX. None left means none. */
export function normalizeTags(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    if (typeof t !== 'string') continue;
    const tag = t.trim().replace(/\s+/g, ' ').slice(0, TAG_MAX_LENGTH).trim();
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
    if (out.length >= TAGS_MAX) break;
  }
  return out.length ? out : undefined;
}

/** "walk, hero ,  draft" -> ['walk', 'hero', 'draft'] (commas separate; see normalizeTags). */
export function parseTagList(text: string): string[] {
  return normalizeTags(text.split(',')) ?? [];
}

/** Does `tags` hold `tag` (case-insensitive)? */
export function hasTag(tags: readonly string[] | undefined, tag: string): boolean {
  const want = tag.trim().toLowerCase();
  return !!want && !!tags?.some((t) => t.toLowerCase() === want);
}

/** Apply a notes/tags patch: a field left out is kept; null, '' or [] clears it. Returns the same
 *  object when nothing changes. */
export function withNotes<T extends NotesFields>(target: T, patch: { notes?: string | null; tags?: string[] | null }): T {
  const out = { ...target };
  if (patch.notes !== undefined) {
    const n = normalizeNotes(patch.notes ?? '');
    if (n === undefined) delete out.notes;
    else out.notes = n;
  }
  if (patch.tags !== undefined) {
    const t = normalizeTags(patch.tags ?? []);
    if (t === undefined) delete out.tags;
    else out.tags = t;
  }
  const same = out.notes === target.notes && JSON.stringify(out.tags) === JSON.stringify(target.tags) && ('notes' in out) === ('notes' in target) && ('tags' in out) === ('tags' in target);
  return same ? target : out;
}

/** Markers as stored: finite non-negative times (ms precision), trimmed capped labels, unique ids,
 *  sorted by time (stable), at most MARKERS_MAX. None left means none. */
export function normalizeMarkers(raw: unknown): TimeMarker[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: TimeMarker[] = [];
  const ids = new Set<string>();
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue;
    const { id, time, label } = m as Record<string, unknown>;
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) continue;
    if (typeof label !== 'string' || !label.trim()) continue;
    let mid = typeof id === 'string' && id ? id : `marker-${out.length + 1}`;
    for (let n = 2; ids.has(mid); n++) mid = `${typeof id === 'string' && id ? id : 'marker'}-${n}`;
    ids.add(mid);
    out.push({ id: mid, time: Math.round(time * 1000) / 1000, label: label.trim().slice(0, MARKER_LABEL_MAX).trim() });
    if (out.length >= MARKERS_MAX) break;
  }
  out.sort((a, b) => a.time - b.time);
  return out.length ? out : undefined;
}

/** The markers of a scene (by id) of a multi-scene project, or of a single-scene project's
 *  timeline (sceneId null/undefined). */
export function sceneMarkers(project: Project, sceneId?: string | null): TimeMarker[] {
  if (project.scenes) {
    const sc = project.scenes.find((s) => s.id === sceneId) ?? (sceneId == null ? project.scenes[0] : undefined);
    return sc?.markers ?? [];
  }
  return project.markers ?? [];
}

/** Replace those markers (normalized; an empty list removes the field). */
export function withSceneMarkers(project: Project, sceneId: string | null | undefined, markers: TimeMarker[]): Project {
  const kept = normalizeMarkers(markers);
  if (project.scenes) {
    const target = project.scenes.find((s) => s.id === sceneId) ?? (sceneId == null ? project.scenes[0] : undefined);
    if (!target) throw new Error(`no scene "${sceneId}"`);
    return {
      ...project,
      scenes: project.scenes.map((sc) => {
        if (sc !== target) return sc;
        const next: Scene = { ...sc, markers: kept };
        if (!kept) delete next.markers;
        return next;
      }),
    };
  }
  const next: Project = { ...project, markers: kept };
  if (!kept) delete next.markers;
  return next;
}

/** A copy of the project without notes, tags or markers anywhere (objects in scenes and symbols
 *  included): what exports embed. Returns the same project when there is nothing to strip. */
export function stripAuthoringNotes(project: Project): Project {
  let changed = false;
  const strip = <T extends NotesFields & { markers?: TimeMarker[] }>(o: T): T => {
    if (!('notes' in o) && !('tags' in o) && !('markers' in o)) return o;
    changed = true;
    const out = { ...o };
    delete out.notes;
    delete out.tags;
    delete out.markers;
    return out;
  };
  const objs = <T extends NotesFields>(list: T[]): T[] => {
    const next = list.map(strip);
    return next.some((o, i) => o !== list[i]) ? next : list;
  };
  const out: Project = strip({
    ...project,
    objects: objs(project.objects),
    assets: project.assets.map((a) => (a.kind === 'symbol' ? (() => {
      const o = objs(a.objects);
      return o === a.objects ? a : { ...a, objects: o };
    })() : a)),
    ...(project.scenes ? { scenes: project.scenes.map((sc) => strip({ ...sc, objects: objs(sc.objects) })) } : {}),
  });
  return changed ? out : project;
}
