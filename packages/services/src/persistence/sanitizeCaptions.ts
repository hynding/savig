import type { CaptionCue, CaptionTrack, Project } from '@savig/engine';

// Captions (roadmap 19, spec 2026-12-16-captions-design): load-time check. Keeps tracks with an
// id and at least one well-formed cue (finite start < end, text a string capped at 2,000 chars),
// sorted by start; caps at 64 tracks and 20,000 cues each. Nothing usable drops `captions`.
const MAX_TRACKS = 64;
const MAX_CUES = 20000;

function cleanCue(v: unknown): CaptionCue | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  if (typeof c.start !== 'number' || typeof c.end !== 'number' || !Number.isFinite(c.start) || !Number.isFinite(c.end)) return null;
  if (!(c.end > c.start) || c.start < 0 || typeof c.text !== 'string' || !c.text.trim()) return null;
  return { start: c.start, end: c.end, text: c.text.slice(0, 2000) };
}

function cleanTrack(v: unknown, seen: Set<string>): CaptionTrack | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as Record<string, unknown>;
  if (typeof t.id !== 'string' || !t.id || seen.has(t.id) || !Array.isArray(t.cues)) return null;
  const cues = t.cues.slice(0, MAX_CUES).map(cleanCue).filter((c): c is CaptionCue => !!c).sort((a, b) => a.start - b.start || a.end - b.end);
  if (!cues.length) return null;
  seen.add(t.id);
  const out: CaptionTrack = { id: t.id, label: typeof t.label === 'string' && t.label.trim() ? t.label.slice(0, 200) : 'Captions', cues };
  if (typeof t.lang === 'string' && /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(t.lang)) out.lang = t.lang;
  if (t.default === true) out.default = true;
  return out;
}

/** JSON with object keys sorted, so key order alone never counts as a change. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

export function sanitizeCaptions(project: Project): Project {
  if (!('captions' in project)) return project;
  const raw = (project as { captions?: unknown }).captions;
  const seen = new Set<string>();
  const tracks = Array.isArray(raw) ? raw.slice(0, MAX_TRACKS).map((t) => cleanTrack(t, seen)).filter((t): t is CaptionTrack => !!t) : [];
  if (tracks.length && canon(tracks) === canon(raw)) return project;
  const out = { ...project };
  if (tracks.length) out.captions = tracks;
  else delete out.captions;
  return out;
}
