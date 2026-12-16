// Ease presets and saved eases (roadmap 18, spec 2026-12-16-saved-eases-design.md). Built-in named
// curves (Animate's classic ease presets) and the document's own named curves. Applying one copies
// its curve into the keyframe, so a key never points at a saved ease and every renderer is
// unchanged.

import type { CubicBezierEasing, Easing, Project, SavedEase } from './types';

const bez = (p1: number, p2: number, p3: number, p4: number): CubicBezierEasing => ({ type: 'cubicBezier', p1, p2, p3, p4 });

/** Built-in ease presets, grouped by family (In, Out, In Out each). Control points stay inside the
 *  curve editor's range (y in -0.5..1.5), so the Back eases overshoot by half. */
export const BUILTIN_EASES: ReadonlyArray<{ name: string; easing: CubicBezierEasing }> = [
  { name: 'Sine In', easing: bez(0.12, 0, 0.39, 0) },
  { name: 'Sine Out', easing: bez(0.61, 1, 0.88, 1) },
  { name: 'Sine In Out', easing: bez(0.37, 0, 0.63, 1) },
  { name: 'Quad In', easing: bez(0.11, 0, 0.5, 0) },
  { name: 'Quad Out', easing: bez(0.5, 1, 0.89, 1) },
  { name: 'Quad In Out', easing: bez(0.45, 0, 0.55, 1) },
  { name: 'Cubic In', easing: bez(0.32, 0, 0.67, 0) },
  { name: 'Cubic Out', easing: bez(0.33, 1, 0.68, 1) },
  { name: 'Cubic In Out', easing: bez(0.65, 0, 0.35, 1) },
  { name: 'Quart In', easing: bez(0.5, 0, 0.75, 0) },
  { name: 'Quart Out', easing: bez(0.25, 1, 0.5, 1) },
  { name: 'Quart In Out', easing: bez(0.76, 0, 0.24, 1) },
  { name: 'Quint In', easing: bez(0.64, 0, 0.78, 0) },
  { name: 'Quint Out', easing: bez(0.22, 1, 0.36, 1) },
  { name: 'Quint In Out', easing: bez(0.83, 0, 0.17, 1) },
  { name: 'Expo In', easing: bez(0.7, 0, 0.84, 0) },
  { name: 'Expo Out', easing: bez(0.16, 1, 0.3, 1) },
  { name: 'Expo In Out', easing: bez(0.87, 0, 0.13, 1) },
  { name: 'Circ In', easing: bez(0.55, 0, 1, 0.45) },
  { name: 'Circ Out', easing: bez(0, 0.55, 0.45, 1) },
  { name: 'Circ In Out', easing: bez(0.85, 0, 0.15, 1) },
  { name: 'Back In', easing: bez(0.36, 0, 0.66, -0.5) },
  { name: 'Back Out', easing: bez(0.34, 1.5, 0.64, 1) },
  { name: 'Back In Out', easing: bez(0.68, -0.5, 0.32, 1.5) },
];

export const MAX_SAVED_EASES = 200;
const EASE_NAME_MAX = 60;

const finite = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** A well-formed cubic-bezier easing: x control points in 0..1, y in -0.5..1.5. */
export function isCubicBezierEasing(v: unknown): v is CubicBezierEasing {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return o.type === 'cubicBezier' && finite(o.p1, 0, 1) && finite(o.p2, -0.5, 1.5) && finite(o.p3, 0, 1) && finite(o.p4, -0.5, 1.5);
}

export function isSavedEase(v: unknown): v is SavedEase {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === 'string' && o.id.length > 0 && o.id.length <= 100 && typeof o.name === 'string' && o.name.trim().length > 0 && o.name.length <= EASE_NAME_MAX && isCubicBezierEasing(o.easing);
}

const sameCurve = (a: CubicBezierEasing, b: CubicBezierEasing) =>
  Math.abs(a.p1 - b.p1) < 1e-9 && Math.abs(a.p2 - b.p2) < 1e-9 && Math.abs(a.p3 - b.p3) < 1e-9 && Math.abs(a.p4 - b.p4) < 1e-9;

/** The name of the built-in or saved ease with exactly this curve, if any. */
export function easeNameOf(easing: Easing, saved: readonly SavedEase[] = []): string | undefined {
  if (typeof easing === 'string') return undefined;
  return saved.find((e) => sameCurve(e.easing, easing))?.name ?? BUILTIN_EASES.find((e) => sameCurve(e.easing, easing))?.name;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

/** Look an ease up by name: the four basic names, a saved ease, then a built-in preset. Case,
 *  spaces, dashes and underscores are ignored ("backOut", "Back Out", "back-out"). */
export function easeByName(name: string, saved: readonly SavedEase[] = []): Easing | undefined {
  const n = norm(name);
  for (const basic of ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const) if (norm(basic) === n) return basic;
  const own = saved.find((e) => norm(e.name) === n);
  if (own) return { ...own.easing };
  const builtin = BUILTIN_EASES.find((e) => norm(e.name) === n);
  return builtin ? { ...builtin.easing } : undefined;
}

/** `project` with `easing` saved as `name`; a saved ease of the same name (any case) is replaced. */
export function saveEase(project: Project, name: string, easing: CubicBezierEasing, id: string): Project {
  const clean = name.trim().slice(0, EASE_NAME_MAX);
  if (!clean) throw new Error('An ease needs a name.');
  if (!isCubicBezierEasing(easing)) throw new Error('Only a custom curve can be saved as an ease.');
  const list = project.eases ?? [];
  const existing = list.find((e) => e.name.toLowerCase() === clean.toLowerCase());
  const entry: SavedEase = { id: existing?.id ?? id, name: clean, easing: { ...easing } };
  const next = existing ? list.map((e) => (e === existing ? entry : e)) : [...list, entry];
  if (next.length > MAX_SAVED_EASES) throw new Error(`A document holds at most ${MAX_SAVED_EASES} saved eases.`);
  return { ...project, eases: next };
}

/** `project` without saved ease `id` (the field goes away with the last one). */
export function deleteEase(project: Project, id: string): Project {
  if (!project.eases?.some((e) => e.id === id)) return project;
  const next = project.eases.filter((e) => e.id !== id);
  const out = { ...project };
  if (next.length) out.eases = next;
  else delete out.eases;
  return out;
}
