import { describe, it, expect } from 'vitest';
import {
  BUILTIN_BRUSHES,
  brushPack,
  brushSettingsOf,
  findBrush,
  isBrushPreset,
  matchingBrush,
  mergeBrushes,
  readBrushPack,
  type BrushPreset,
} from './brushPresets';
import { buildBrushWidthFn } from './brush';

const mine: BrushPreset = { id: 'b1', name: 'Scratchy', size: 3, smoothing: 0.2, taperIn: 0.1, taperOut: 0, usePressure: true, pressureSensitivity: 0.5 };

describe('brush presets', () => {
  it('built-ins are valid, unique and flagged', () => {
    expect(BUILTIN_BRUSHES.every(isBrushPreset)).toBe(true);
    expect(new Set(BUILTIN_BRUSHES.map((b) => b.id)).size).toBe(BUILTIN_BRUSHES.length);
    expect(BUILTIN_BRUSHES.every((b) => b.builtin)).toBe(true);
  });

  it('validates ranges', () => {
    expect(isBrushPreset(mine)).toBe(true);
    expect(isBrushPreset({ ...mine, size: 0 })).toBe(false);
    expect(isBrushPreset({ ...mine, taperIn: 0.9 })).toBe(false);
    expect(isBrushPreset({ ...mine, name: '  ' })).toBe(false);
    expect(isBrushPreset({ ...mine, pressureSensitivity: 2 })).toBe(false);
    expect(isBrushPreset(null)).toBe(false);
  });

  it('settings drop the default sensitivity', () => {
    expect(brushSettingsOf({ ...mine, pressureSensitivity: 1 })).not.toHaveProperty('pressureSensitivity');
    expect(brushSettingsOf(mine).pressureSensitivity).toBe(0.5);
  });

  it('finds by id or name (library first) and matches settings', () => {
    expect(findBrush('marker')?.id).toBe('builtin-marker');
    expect(findBrush('b1', [mine])).toBe(mine);
    expect(findBrush('SCRATCHY', [mine])).toBe(mine);
    expect(findBrush('nope')).toBeUndefined();
    expect(matchingBrush(brushSettingsOf(mine), [mine])).toBe(mine);
    const pen = BUILTIN_BRUSHES[0];
    expect(matchingBrush(brushSettingsOf(pen))?.id).toBe(pen.id);
    expect(matchingBrush({ ...brushSettingsOf(pen), size: 77 })).toBeUndefined();
  });

  it('packs round-trip without built-ins and reject junk', () => {
    const json = brushPack([...BUILTIN_BRUSHES, mine]);
    expect(readBrushPack(json)).toEqual([mine]);
    expect(readBrushPack(JSON.stringify([mine, { id: 'x' }]))).toEqual([mine]);
    expect(() => readBrushPack('nope')).toThrow(/not JSON/);
    expect(() => readBrushPack('{"a":1}')).toThrow(/not a brush pack/);
  });

  it('merge skips same names and renames clashing ids', () => {
    const r = mergeBrushes([mine], [{ ...mine }, { ...mine, name: 'Other' }, { ...mine, id: 'b2', name: 'Pen' }], () => 'n');
    expect(r.added).toBe(1);
    expect(r.skipped).toBe(2);
    expect(r.brushes[1]).toMatchObject({ id: 'brush-n', name: 'Other' });
  });
});

describe('pressure sensitivity', () => {
  const base = { size: 10, taperIn: 0, taperOut: 0 };
  it('1 (or absent) keeps the full range', () => {
    expect(buildBrushWidthFn({ ...base, pressureAtT: () => 1 })(0.5)).toBeCloseTo(20);
    expect(buildBrushWidthFn({ ...base, pressureAtT: () => 1, pressureSensitivity: 1 })(0.5)).toBeCloseTo(20);
    expect(buildBrushWidthFn({ ...base, pressureAtT: () => 0.25 })(0.5)).toBeCloseTo(5);
  });
  it('0 ignores pressure, 0.5 halves its effect', () => {
    expect(buildBrushWidthFn({ ...base, pressureAtT: () => 1, pressureSensitivity: 0 })(0.5)).toBeCloseTo(10);
    expect(buildBrushWidthFn({ ...base, pressureAtT: () => 1, pressureSensitivity: 0.5 })(0.5)).toBeCloseTo(15);
    expect(buildBrushWidthFn({ ...base, pressureAtT: () => 0, pressureSensitivity: 0.5 })(0.5)).toBeCloseTo(5);
  });
});
