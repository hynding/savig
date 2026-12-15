// Filter presets (spec 2026-12-15-filter-presets): a named filter stack saved from one object and
// applied to others — built-ins plus the user's own, kept in the personal preset library (outside
// any project) and shared as packs, like motion presets (spec 2026-11-16-preset-library).
import { FILTER_PARAMS, filterTrackKey, isFilterKind, RAMP_FILTER_KINDS } from './filters';
import { interpolate } from './interpolate';
import type { ObjectFilter, SceneObject } from './types';

/** A preset's filter: an `ObjectFilter` without its id (fresh ids are made on apply). */
export type FilterPresetFilter = Omit<ObjectFilter, 'id'>;

export interface FilterPreset {
  id: string;
  name: string;
  filters: FilterPresetFilter[];
  /** Set on built-ins only. */
  builtin?: true;
}

/** Most filters one preset may hold (an object's stack is the same in practice). */
export const MAX_PRESET_FILTERS = 16;

export const BUILTIN_FILTER_PRESETS: readonly FilterPreset[] = [
  {
    id: 'builtin-soft-shadow',
    name: 'Soft shadow',
    builtin: true,
    filters: [{ kind: 'dropShadow', params: { dx: 0, dy: 6, blur: 10, opacity: 0.35 }, color: '#000000' }],
  },
  {
    id: 'builtin-neon',
    name: 'Neon',
    builtin: true,
    filters: [
      { kind: 'glow', params: { blur: 4, strength: 2, opacity: 1 }, color: '#ffffff' },
      { kind: 'glow', params: { blur: 14, strength: 2.5, opacity: 1 }, color: '#00e5ff' },
    ],
  },
  {
    id: 'builtin-embossed',
    name: 'Embossed',
    builtin: true,
    filters: [{ kind: 'bevel', params: { blur: 3, strength: 1, distance: 3, angle: 45, type: 0, knockout: 0 }, color: '#ffffff', shadowColor: '#000000' }],
  },
  {
    id: 'builtin-sunset-glow',
    name: 'Sunset glow',
    builtin: true,
    filters: [
      {
        kind: 'gradientGlow',
        params: { blur: 12, strength: 1.5, distance: 0, angle: 45, type: 1, knockout: 0 },
        ramp: [
          { offset: 0, color: '#ff006e', opacity: 0 },
          { offset: 0.5, color: '#ff6b00', opacity: 0.8 },
          { offset: 1, color: '#ffd000', opacity: 1 },
        ],
      },
    ],
  },
];

const isStr = (v: unknown): v is string => typeof v === 'string';

/** A well-formed preset filter: a known kind, finite known params, string colors, a 2+ stop ramp. */
function isPresetFilter(v: unknown): v is FilterPresetFilter {
  if (!v || typeof v !== 'object') return false;
  const f = v as Record<string, unknown>;
  if (!isFilterKind(f.kind) || !f.params || typeof f.params !== 'object') return false;
  const known = FILTER_PARAMS[f.kind];
  for (const [k, n] of Object.entries(f.params as Record<string, unknown>)) {
    if (!(k in known) || typeof n !== 'number' || !Number.isFinite(n)) return false;
  }
  if (f.color !== undefined && !isStr(f.color)) return false;
  if (f.shadowColor !== undefined && !isStr(f.shadowColor)) return false;
  if (f.enabled !== undefined && typeof f.enabled !== 'boolean') return false;
  if (f.ramp !== undefined) {
    if (!Array.isArray(f.ramp) || f.ramp.length < 2 || f.ramp.length > 32) return false;
    for (const st of f.ramp as unknown[]) {
      const s = st as Record<string, unknown> | null;
      if (!s || typeof s.offset !== 'number' || !(s.offset >= 0 && s.offset <= 1) || !isStr(s.color)) return false;
      if (s.opacity !== undefined && !(typeof s.opacity === 'number' && s.opacity >= 0 && s.opacity <= 1)) return false;
    }
  }
  return true;
}

export function isFilterPreset(v: unknown): v is FilterPreset {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  return (
    isStr(p.id) && p.id.length > 0 && isStr(p.name) && Array.isArray(p.filters) &&
    p.filters.length > 0 && p.filters.length <= MAX_PRESET_FILTERS && p.filters.every(isPresetFilter)
  );
}

/** A preset from an object's filter stack, each animated param frozen at `time`. Null when the
 *  object has no filters. Disabled filters are kept (disabled). */
export function filterPresetFromObject(obj: SceneObject, name: string, id: string, time = 0): FilterPreset | null {
  const filters = (obj.filters ?? []).filter((f) => isFilterKind(f.kind)).slice(0, MAX_PRESET_FILTERS);
  if (!filters.length) return null;
  return {
    id,
    name: name.trim() || 'Filter preset',
    filters: filters.map((f) => {
      const params: Record<string, number> = {};
      for (const k of Object.keys(FILTER_PARAMS[f.kind])) {
        const track = obj.filterTracks?.[filterTrackKey(f.id, k)];
        const v = track && track.length ? interpolate(track, time) : f.params?.[k];
        if (typeof v === 'number' && Number.isFinite(v)) params[k] = v;
      }
      return {
        kind: f.kind,
        params,
        ...(f.color !== undefined ? { color: f.color } : {}),
        ...(f.kind === 'bevel' && f.shadowColor !== undefined ? { shadowColor: f.shadowColor } : {}),
        ...(RAMP_FILTER_KINDS.includes(f.kind) && f.ramp ? { ramp: structuredClone(f.ramp) } : {}),
        ...(f.enabled === false ? { enabled: false } : {}),
      };
    }),
  };
}

/** `obj` with the preset's filters: `replace` swaps the whole stack (and drops its filter
 *  keyframes); `append` adds after the existing filters. Fresh filter ids come from `makeId`. */
export function applyFilterPreset(obj: SceneObject, preset: FilterPreset, mode: 'replace' | 'append', makeId: () => string): SceneObject {
  const added: ObjectFilter[] = preset.filters.map((f) => ({ ...structuredClone(f), id: makeId() }));
  const out = { ...obj };
  if (mode === 'replace') {
    out.filters = added;
    delete out.filterTracks;
    if (out.modifiers) {
      const mods = Object.fromEntries(Object.entries(out.modifiers).filter(([k]) => !k.startsWith('filter:')));
      if (Object.keys(mods).length) out.modifiers = mods as SceneObject['modifiers'];
      else delete out.modifiers;
    }
  } else {
    out.filters = [...(obj.filters ?? []), ...added];
  }
  return out;
}

/** A preset by id among `own` then the built-ins. */
export function findFilterPreset(id: string, own: readonly FilterPreset[] = []): FilterPreset | undefined {
  return own.find((p) => p.id === id) ?? BUILTIN_FILTER_PRESETS.find((p) => p.id === id);
}

/** A preset found by id, or else by name (case-insensitive) — for agents. */
export function resolveFilterPreset(ref: string, own: readonly FilterPreset[] = []): FilterPreset | undefined {
  const all = [...own, ...BUILTIN_FILTER_PRESETS];
  const lower = ref.trim().toLowerCase();
  return all.find((p) => p.id === ref) ?? all.find((p) => p.name.toLowerCase() === lower);
}

/** Filter preset packs: a shareable file of filter presets. */
export const FILTER_PRESET_PACK_FORMAT = 'savig-filter-preset-pack';

export interface FilterPresetPack {
  format: typeof FILTER_PRESET_PACK_FORMAT;
  version: 1;
  name?: string;
  presets: FilterPreset[];
}

export function createFilterPresetPack(presets: readonly FilterPreset[], name?: string): FilterPresetPack {
  return {
    format: FILTER_PRESET_PACK_FORMAT,
    version: 1,
    ...(name ? { name } : {}),
    presets: presets.map(({ builtin: _b, ...p }) => structuredClone(p)),
  };
}

/** The presets in a pack's parsed JSON (a pack, a bare array, or one preset). Malformed entries
 *  are skipped; throws when nothing usable is there. */
export function readFilterPresetPack(json: unknown): FilterPreset[] {
  const list: unknown[] = Array.isArray(json)
    ? json
    : json && typeof json === 'object' && Array.isArray((json as { presets?: unknown }).presets)
      ? (json as { presets: unknown[] }).presets
      : isFilterPreset(json)
        ? [json]
        : [];
  const ok = list.filter(isFilterPreset);
  if (!ok.length) throw new Error('This file has no SaViG filter presets in it.');
  return ok.map(({ builtin: _b, ...p }) => structuredClone(p));
}

const sameStack = (a: FilterPreset, b: FilterPreset) => a.name === b.name && JSON.stringify(a.filters) === JSON.stringify(b.filters);

/** Add `incoming` to `into`: exact duplicates (same name and filters) are skipped; an id that is
 *  taken, or names a built-in, gets a fresh `custom-…` id. */
export function mergeFilterPresets(
  into: readonly FilterPreset[],
  incoming: readonly FilterPreset[],
  makeId: () => string,
): { presets: FilterPreset[]; added: number; skipped: number } {
  const out = [...into];
  let added = 0;
  let skipped = 0;
  for (const p of incoming) {
    if (out.some((q) => sameStack(q, p))) {
      skipped++;
      continue;
    }
    const taken = out.some((q) => q.id === p.id) || BUILTIN_FILTER_PRESETS.some((q) => q.id === p.id);
    out.push({ ...structuredClone(p), id: taken ? `custom-${makeId()}` : p.id });
    added++;
  }
  return { presets: out, added, skipped };
}
