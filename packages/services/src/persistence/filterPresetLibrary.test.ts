// Filter presets (spec 2026-12-15-filter-presets): browser storage for the user's filter presets.
import { describe, expect, it } from 'vitest';
import { createFilterPresetLibraryStore, FILTER_PRESET_LIBRARY_KEY, parseFilterPresetLibrary } from './filterPresetLibrary';

const mine = { id: 'm', name: 'Mine', filters: [{ kind: 'blur' as const, params: { blur: 2 } }] };

describe('filter preset library storage', () => {
  it('round trips through storage', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const lib = createFilterPresetLibraryStore(storage);
    expect(lib.load()).toEqual([]);
    expect(lib.save([mine])).toBe(true);
    expect(JSON.parse(map.get(FILTER_PRESET_LIBRARY_KEY)!)).toEqual({ version: 1, presets: [mine] });
    expect(lib.load()).toEqual([mine]);
  });

  it('skips malformed and duplicate entries, drops built-in flags, survives bad JSON', () => {
    expect(parseFilterPresetLibrary('{nope')).toEqual([]);
    expect(parseFilterPresetLibrary(null)).toEqual([]);
    const text = JSON.stringify({ presets: [mine, { ...mine, name: 'dup' }, { id: 'x', name: 'x', filters: [] }, { ...mine, id: 'b', builtin: true }] });
    expect(parseFilterPresetLibrary(text)).toEqual([mine, { ...mine, id: 'b' }]);
  });

  it('failing storage degrades', () => {
    const lib = createFilterPresetLibraryStore({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } });
    expect(lib.load()).toEqual([]);
    expect(lib.save([mine])).toBe(false);
    expect(createFilterPresetLibraryStore(null).save([mine])).toBe(false);
  });
});
