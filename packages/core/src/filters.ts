/** Headless filter builders (spec 2026-11-13-filters §DSL / MCP, slice 3) — the agent path to
 *  Flash-style filters. Same contract as build.ts: pure, id-addressed, root-scene only (MCP wraps
 *  them in `withScene`), fail loud on bad references, kinds or params. */
import {
  applyFilterPreset as applyPresetToObject,
  BUILTIN_FILTER_PRESETS,
  createFilter,
  createFilterPresetPack,
  createKeyframe,
  FILTER_DEFAULT_COLOR,
  FILTER_KINDS,
  FILTER_PARAMS,
  filterPresetFromObject,
  filterTrackKey,
  isFilterKind,
  isFilterPreset,
  newId,
  RAMP_FILTER_KINDS,
  readFilterPresetPack,
  resolveFilterPreset,
  upsertKeyframe,
  withoutFilterModifiers,
} from '@savig/engine';
import type { Easing, FilterKind, FilterPreset, FilterPresetPack, GradientStop, ObjectFilter, Project, SceneObject } from '@savig/engine';

export interface FilterSpec {
  kind: FilterKind;
  /** Stable id (default: generated). Unique within the object. */
  id?: string;
  /** Param overrides; the rest take the kind's defaults. */
  params?: Record<string, number>;
  /** dropShadow / glow color; bevel highlight color. */
  color?: string;
  /** bevel only: the shadow color. */
  shadowColor?: string;
  /** gradientGlow / gradientBevel only: 2..32 color stops, offsets 0..1. */
  ramp?: GradientStop[];
  /** false = skipped when rendering (default on). */
  enabled?: boolean;
}

function requireObject(project: Project, id: string): SceneObject {
  const o = project.objects.find((x) => x.id === id);
  if (!o) throw new Error(`savig/core: no object with id "${id}"`);
  return o;
}

function requireFilter(o: SceneObject, filterId: string): ObjectFilter {
  const f = o.filters?.find((x) => x.id === filterId);
  if (!f) throw new Error(`savig/core: object "${o.id}" has no filter "${filterId}"`);
  return f;
}

function checkParams(kind: FilterKind, params: Record<string, unknown> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    if (!(k in FILTER_PARAMS[kind])) {
      throw new Error(`savig/core: ${kind} has no param "${k}" (params: ${Object.keys(FILTER_PARAMS[kind]).join(', ')})`);
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`savig/core: ${kind}.${k} must be a finite number`);
    out[k] = v;
  }
  return out;
}

function checkColor(kind: FilterKind, color: unknown): void {
  if (color === undefined) return;
  if (FILTER_DEFAULT_COLOR[kind] === undefined) throw new Error(`savig/core: ${kind} has no color`);
  if (typeof color !== 'string') throw new Error('savig/core: filter color must be a string');
}

function checkShadowColor(kind: FilterKind, color: unknown): void {
  if (color === undefined) return;
  if (kind !== 'bevel') throw new Error(`savig/core: only bevel has a shadowColor (not ${kind})`);
  if (typeof color !== 'string') throw new Error('savig/core: filter shadowColor must be a string');
}

/** A gradient filter's ramp: 2..32 stops with a 0..1 offset, a string color and an optional 0..1
 *  opacity; returned sorted by offset. */
function checkRamp(kind: FilterKind, ramp: unknown): GradientStop[] | undefined {
  if (ramp === undefined) return undefined;
  if (!RAMP_FILTER_KINDS.includes(kind)) throw new Error(`savig/core: only ${RAMP_FILTER_KINDS.join(' / ')} have a ramp (not ${kind})`);
  if (!Array.isArray(ramp) || ramp.length < 2 || ramp.length > 32) throw new Error('savig/core: a filter ramp needs 2..32 stops');
  const stops = ramp.map((st, i) => {
    const o = st as Partial<GradientStop> | null;
    if (!o || typeof o.offset !== 'number' || !(o.offset >= 0 && o.offset <= 1)) throw new Error(`savig/core: ramp stop ${i} needs an offset in 0..1`);
    if (typeof o.color !== 'string') throw new Error(`savig/core: ramp stop ${i} needs a color string`);
    if (o.opacity !== undefined && !(typeof o.opacity === 'number' && o.opacity >= 0 && o.opacity <= 1)) throw new Error(`savig/core: ramp stop ${i} opacity must be in 0..1`);
    return { offset: o.offset, color: o.color, ...(o.opacity !== undefined ? { opacity: o.opacity } : {}) };
  });
  return stops.sort((a, b) => a.offset - b.offset);
}

function replace(project: Project, next: SceneObject): Project {
  return { ...project, objects: project.objects.map((o) => (o.id === next.id ? next : o)) };
}

/** Append a filter to `objectId`'s stack (filters apply in order, each feeding the next). */
export function addFilter(project: Project, objectId: string, spec: FilterSpec): { project: Project; filterId: string } {
  const o = requireObject(project, objectId);
  if (!isFilterKind(spec.kind)) throw new Error(`savig/core: unknown filter kind "${String(spec.kind)}" (kinds: ${FILTER_KINDS.join(', ')})`);
  const params = checkParams(spec.kind, spec.params);
  checkColor(spec.kind, spec.color);
  checkShadowColor(spec.kind, spec.shadowColor);
  const ramp = checkRamp(spec.kind, spec.ramp);
  const filterId = spec.id ?? newId();
  if (o.filters?.some((f) => f.id === filterId)) throw new Error(`savig/core: object "${objectId}" already has a filter "${filterId}"`);
  const f = createFilter(spec.kind, filterId, {
    params,
    ...(spec.color !== undefined ? { color: spec.color } : {}),
    ...(spec.shadowColor !== undefined ? { shadowColor: spec.shadowColor } : {}),
    ...(ramp ? { ramp } : {}),
    ...(spec.enabled === false ? { enabled: false } : {}),
  });
  return { project: replace(project, { ...o, filters: [...(o.filters ?? []), f] }), filterId };
}

/** Patch a filter's static params / color / enabled flag. */
export function setFilter(
  project: Project,
  objectId: string,
  filterId: string,
  patch: { params?: Record<string, number>; color?: string; shadowColor?: string; ramp?: GradientStop[]; enabled?: boolean },
): Project {
  const o = requireObject(project, objectId);
  const f = requireFilter(o, filterId);
  const params = checkParams(f.kind, patch.params);
  checkColor(f.kind, patch.color);
  checkShadowColor(f.kind, patch.shadowColor);
  const ramp = checkRamp(f.kind, patch.ramp);
  const next: ObjectFilter = {
    ...f,
    params: { ...f.params, ...params },
    ...(patch.color !== undefined ? { color: patch.color } : {}),
    ...(patch.shadowColor !== undefined ? { shadowColor: patch.shadowColor } : {}),
    ...(ramp ? { ramp } : {}),
  };
  if (patch.enabled === false) next.enabled = false;
  else if (patch.enabled === true) delete next.enabled;
  return replace(project, { ...o, filters: o.filters!.map((x) => (x.id === filterId ? next : x)) });
}

/** Remove a filter and its param tracks. */
export function removeFilter(project: Project, objectId: string, filterId: string): Project {
  const o = requireObject(project, objectId);
  requireFilter(o, filterId);
  const out: SceneObject = withoutFilterModifiers(o, filterId);
  const filters = o.filters!.filter((f) => f.id !== filterId);
  if (filters.length) out.filters = filters;
  else delete out.filters;
  const tracks = Object.fromEntries(Object.entries(o.filterTracks ?? {}).filter(([k]) => !k.startsWith(`${filterId}.`)));
  if (Object.keys(tracks).length) out.filterTracks = tracks;
  else delete out.filterTracks;
  return replace(project, out);
}

/** Upsert one keyframe on a filter param's track (the track overrides the static param). */
export function setFilterKeyframe(
  project: Project,
  opts: { objectId: string; filterId: string; param: string; time: number; value: number; easing?: Easing },
): Project {
  const o = requireObject(project, opts.objectId);
  const f = requireFilter(o, opts.filterId);
  checkParams(f.kind, { [opts.param]: opts.value });
  if (!Number.isFinite(opts.time) || opts.time < 0) throw new Error('savig/core: keyframe time must be a finite number >= 0');
  const key = filterTrackKey(opts.filterId, opts.param);
  const track = upsertKeyframe(o.filterTracks?.[key] ?? [], createKeyframe(opts.time, opts.value, { easing: opts.easing ?? 'linear' }));
  return replace(project, { ...o, filterTracks: { ...o.filterTracks, [key]: track } });
}

/** Set a whole param track in one call (keyframes in any order; replaces an existing track). */
export function animateFilter(
  project: Project,
  objectId: string,
  filterId: string,
  param: string,
  keyframes: Array<{ t: number; value: number; easing?: Easing }>,
): Project {
  const o = requireObject(project, objectId);
  requireFilter(o, filterId);
  if (!Array.isArray(keyframes) || keyframes.length === 0) throw new Error('savig/core: animateFilter needs at least one keyframe');
  let p = replace(project, { ...o, filterTracks: Object.fromEntries(Object.entries(o.filterTracks ?? {}).filter(([k]) => k !== filterTrackKey(filterId, param))) });
  for (const k of keyframes) p = setFilterKeyframe(p, { objectId, filterId, param, time: k.t, value: k.value, easing: k.easing });
  return p;
}

// --- Filter presets (spec 2026-12-15-filter-presets) ---

/** The built-in filter presets plus `own` ones: id, name and kinds, for agents to pick from. */
export function listFilterPresets(own: readonly FilterPreset[] = []): Array<{ id: string; name: string; builtin: boolean; kinds: FilterKind[] }> {
  return [...BUILTIN_FILTER_PRESETS, ...own].map((p) => ({ id: p.id, name: p.name, builtin: p.builtin === true, kinds: p.filters.map((f) => f.kind) }));
}

/** Apply a filter preset — a built-in or `own` preset by id or name, or a preset object — to each
 *  of `objectIds`: `replace` (default) swaps their filters, `append` adds after them. */
export function applyFilterPresetTo(
  project: Project,
  objectIds: readonly string[],
  preset: string | FilterPreset,
  opts: { mode?: 'replace' | 'append'; presets?: readonly FilterPreset[] } = {},
): Project {
  const p = typeof preset === 'string' ? resolveFilterPreset(preset, opts.presets) : preset;
  if (!p) throw new Error(`savig/core: no filter preset "${String(preset)}" (presets: ${listFilterPresets(opts.presets).map((x) => x.name).join(', ')})`);
  if (!isFilterPreset(p)) throw new Error('savig/core: malformed filter preset');
  if (!objectIds.length) throw new Error('savig/core: applyFilterPresetTo needs at least one object id');
  const mode = opts.mode ?? 'replace';
  if (mode !== 'replace' && mode !== 'append') throw new Error(`savig/core: mode must be 'replace' or 'append'`);
  let out = project;
  for (const id of objectIds) out = replace(out, applyPresetToObject(requireObject(out, id), p, mode, newId));
  return out;
}

/** An object's filter stack as a preset (animated params frozen at `time`, default 0). */
export function filterPresetOf(project: Project, objectId: string, name: string, opts: { id?: string; time?: number } = {}): FilterPreset {
  const p = filterPresetFromObject(requireObject(project, objectId), name, opts.id ?? `custom-${newId()}`, opts.time ?? 0);
  if (!p) throw new Error(`savig/core: object "${objectId}" has no filters to save`);
  return p;
}

/** A shareable filter preset pack (the editor imports it from the Inspector). */
export function filterPresetPack(presets: readonly FilterPreset[], name?: string): FilterPresetPack {
  return createFilterPresetPack(presets, name);
}

/** The presets in a pack's parsed JSON; throws when none are usable. */
export function readFilterPresets(json: unknown): FilterPreset[] {
  return readFilterPresetPack(json);
}
