// Filter presets (spec 2026-12-15-filter-presets): the user's own filter presets, kept in this
// browser's localStorage beside the motion preset library (spec 2026-11-16-preset-library) so they
// show up in every project. Best-effort like that library: missing, full or blocked storage
// degrades to an empty / unsaved library.
import { isFilterPreset, type FilterPreset } from '@savig/engine';

export const FILTER_PRESET_LIBRARY_KEY = 'savig-filter-presets';

export interface FilterPresetLibraryStore {
  load(): FilterPreset[];
  /** False when the browser refused the write. */
  save(presets: readonly FilterPreset[]): boolean;
}

/** Well-formed presets from stored JSON, first of each id kept; built-in flags dropped. */
export function parseFilterPresetLibrary(text: string | null): FilterPreset[] {
  if (!text) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { presets?: unknown }).presets) ? (raw as { presets: unknown[] }).presets : [];
  const seen = new Set<string>();
  const out: FilterPreset[] = [];
  for (const p of list) {
    if (!isFilterPreset(p) || seen.has(p.id)) continue;
    seen.add(p.id);
    const own: FilterPreset = { ...p };
    delete own.builtin;
    out.push(own);
  }
  return out;
}

export function createFilterPresetLibraryStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
): FilterPresetLibraryStore {
  return {
    load() {
      try {
        return parseFilterPresetLibrary(storage?.getItem(FILTER_PRESET_LIBRARY_KEY) ?? null);
      } catch {
        return [];
      }
    },
    save(presets) {
      try {
        if (!storage) return false;
        storage.setItem(FILTER_PRESET_LIBRARY_KEY, JSON.stringify({ version: 1, presets }));
        return true;
      } catch {
        return false;
      }
    },
  };
}
