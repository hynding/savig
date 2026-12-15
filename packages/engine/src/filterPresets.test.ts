// Filter presets (spec 2026-12-15-filter-presets).
import { describe, expect, it } from 'vitest';
import {
  applyFilterPreset,
  BUILTIN_FILTER_PRESETS,
  createFilterPresetPack,
  filterPresetFromObject,
  findFilterPreset,
  isFilterPreset,
  mergeFilterPresets,
  readFilterPresetPack,
  resolveFilterPreset,
} from './filterPresets';
import { createFilter } from './filters';
import { createKeyframe, createSceneObject } from './project';

let n = 0;
const ids = () => `n${++n}`;

describe('filter presets', () => {
  it('built-ins are well formed and have unique ids', () => {
    expect(BUILTIN_FILTER_PRESETS.every(isFilterPreset)).toBe(true);
    expect(new Set(BUILTIN_FILTER_PRESETS.map((p) => p.id)).size).toBe(BUILTIN_FILTER_PRESETS.length);
    expect(BUILTIN_FILTER_PRESETS.map((p) => p.name)).toEqual(expect.arrayContaining(['Soft shadow', 'Neon', 'Embossed']));
  });

  it('saves a stack with animated params frozen at the time, without ids', () => {
    const o = createSceneObject('a', {
      id: 'o',
      filters: [createFilter('glow', 'g', { color: '#ff0000' }), { ...createFilter('bevel', 'b', { shadowColor: '#112233' }), enabled: false }],
      filterTracks: { 'g.blur': [createKeyframe(0, 0), createKeyframe(2, 10)] },
    });
    const p = filterPresetFromObject(o, '  Mine ', 'p1', 1)!;
    expect(p.name).toBe('Mine');
    expect(p.filters[0]).toEqual({ kind: 'glow', params: { blur: 5, strength: 1.5, opacity: 1 }, color: '#ff0000' });
    expect(p.filters[1]).toMatchObject({ kind: 'bevel', shadowColor: '#112233', enabled: false });
    expect('id' in p.filters[0]).toBe(false);
    expect(isFilterPreset(p)).toBe(true);
    expect(filterPresetFromObject(createSceneObject('a', { id: 'x' }), 'n', 'p2')).toBeNull();
  });

  it('replace swaps the stack and drops filter keys + modifiers; append keeps them', () => {
    const o = createSceneObject('a', {
      id: 'o',
      filters: [createFilter('blur', 'b')],
      filterTracks: { 'b.blur': [createKeyframe(0, 1)] },
      modifiers: { 'filter:b.blur': { wiggle: { amount: 1, frequency: 1 } }, x: { loop: 'cycle' } } as never,
    });
    const neon = findFilterPreset('builtin-neon')!;
    const r = applyFilterPreset(o, neon, 'replace', ids);
    expect(r.filters!.map((f) => f.kind)).toEqual(['glow', 'glow']);
    expect(new Set(r.filters!.map((f) => f.id)).size).toBe(2);
    expect(r.filterTracks).toBeUndefined();
    expect(Object.keys(r.modifiers!)).toEqual(['x']);
    const a = applyFilterPreset(o, neon, 'append', ids);
    expect(a.filters!.map((f) => f.kind)).toEqual(['blur', 'glow', 'glow']);
    expect(a.filterTracks).toBe(o.filterTracks);
    // the preset itself is never mutated
    r.filters![0].params.blur = 99;
    expect(neon.filters[0].params.blur).toBe(4);
  });

  it('packs round trip; malformed entries are skipped; empty throws', () => {
    const mine = { id: 'm', name: 'Mine', filters: [{ kind: 'blur' as const, params: { blur: 2 } }] };
    const pack = createFilterPresetPack([mine, BUILTIN_FILTER_PRESETS[0]], 'Pack');
    expect(pack.format).toBe('savig-filter-preset-pack');
    expect('builtin' in pack.presets[1]).toBe(false);
    const back = readFilterPresetPack(JSON.parse(JSON.stringify(pack)));
    expect(back.map((p) => p.id)).toEqual(['m', 'builtin-soft-shadow']);
    expect(readFilterPresetPack([mine, { id: 'bad', name: 'x', filters: [{ kind: 'sparkle', params: {} }] }])).toHaveLength(1);
    expect(readFilterPresetPack(mine)).toHaveLength(1);
    expect(() => readFilterPresetPack({ presets: [] })).toThrow(/no SaViG filter presets/);
    expect(isFilterPreset({ id: 'r', name: 'r', filters: [{ kind: 'gradientGlow', params: {}, ramp: [{ offset: 2, color: '#fff' }, { offset: 0, color: '#000' }] }] })).toBe(false);
    expect(isFilterPreset({ id: 'r', name: 'r', filters: [{ kind: 'blur', params: { nope: 1 } }] })).toBe(false);
  });

  it('merge skips duplicates and re-ids taken or built-in ids; resolve finds by id or name', () => {
    const mine = { id: 'm', name: 'Mine', filters: [{ kind: 'blur' as const, params: { blur: 2 } }] };
    const other = { id: 'm', name: 'Other', filters: [{ kind: 'blur' as const, params: { blur: 3 } }] };
    const fake = { id: 'builtin-neon', name: 'Fake', filters: [{ kind: 'blur' as const, params: {} }] };
    let k = 0;
    const r = mergeFilterPresets([mine], [mine, other, fake], () => `z${++k}`);
    expect(r.added).toBe(2);
    expect(r.skipped).toBe(1);
    expect(r.presets.map((p) => p.id)).toEqual(['m', 'custom-z1', 'custom-z2']);
    expect(resolveFilterPreset('neon')?.id).toBe('builtin-neon');
    expect(resolveFilterPreset('m', [mine])?.name).toBe('Mine');
    expect(resolveFilterPreset('nothing')).toBeUndefined();
  });
});
