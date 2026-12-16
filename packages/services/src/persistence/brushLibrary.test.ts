import { describe, it, expect } from 'vitest';
import { BRUSH_LIBRARY_KEY, createBrushLibraryStore, parseBrushLibrary } from './brushLibrary';

const b = { id: 'b1', name: 'Mine', size: 3, smoothing: 0.5, taperIn: 0, taperOut: 0, usePressure: false };

describe('brush library storage', () => {
  it('parses stored brushes, dropping junk, duplicates and builtin flags', () => {
    expect(parseBrushLibrary(null)).toEqual([]);
    expect(parseBrushLibrary('{')).toEqual([]);
    expect(parseBrushLibrary(JSON.stringify({ brushes: [b, b, { id: 1 }, { ...b, id: 'b2', builtin: true }] }))).toEqual([b, { ...b, id: 'b2' }]);
  });

  it('saves and loads through storage, and degrades when storage throws', () => {
    const mem = new Map<string, string>();
    const s = createBrushLibraryStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
    expect(s.save([b])).toBe(true);
    expect(mem.has(BRUSH_LIBRARY_KEY)).toBe(true);
    expect(s.load()).toEqual([b]);
    const bad = createBrushLibraryStore({ getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } });
    expect(bad.load()).toEqual([]);
    expect(bad.save([b])).toBe(false);
    expect(createBrushLibraryStore(null).save([b])).toBe(false);
  });
});
