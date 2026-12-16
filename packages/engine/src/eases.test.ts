import { describe, expect, it } from 'vitest';
import { BUILTIN_EASES, deleteEase, easeByName, easeNameOf, isCubicBezierEasing, isSavedEase, saveEase } from './eases';
import { applyEasing } from './easing';
import { createProject } from './project';
import type { CubicBezierEasing } from './types';

const curve: CubicBezierEasing = { type: 'cubicBezier', p1: 0.2, p2: 0.9, p3: 0.4, p4: 1 };

describe('ease presets', () => {
  it('every built-in is a valid curve with a unique name that starts at 0 and ends at 1', () => {
    expect(new Set(BUILTIN_EASES.map((e) => e.name)).size).toBe(BUILTIN_EASES.length);
    for (const e of BUILTIN_EASES) {
      expect(isCubicBezierEasing(e.easing)).toBe(true);
      expect(applyEasing(e.easing, 0)).toBeCloseTo(0, 6);
      expect(applyEasing(e.easing, 1)).toBeCloseTo(1, 6);
    }
    // Out eases are ahead of linear halfway, In eases behind.
    expect(applyEasing(easeByName('Cubic Out')!, 0.5)).toBeGreaterThan(0.5);
    expect(applyEasing(easeByName('cubic-in')!, 0.5)).toBeLessThan(0.5);
    // Back overshoots.
    const back = easeByName('backOut')!;
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map((t) => applyEasing(back, t)))).toBeGreaterThan(1);
  });

  it('looks eases up by name: basics, saved, built-ins; misses are undefined', () => {
    expect(easeByName('ease-in-out')).toBe('easeInOut');
    expect(easeByName('Linear')).toBe('linear');
    expect(easeByName('Snappy', [{ id: 'a', name: 'Snappy', easing: curve }])).toEqual(curve);
    expect(easeByName('nope')).toBeUndefined();
  });

  it('names a curve, preferring the document\'s own', () => {
    const quad = BUILTIN_EASES.find((e) => e.name === 'Quad Out')!.easing;
    expect(easeNameOf({ ...quad })).toBe('Quad Out');
    expect(easeNameOf({ ...quad }, [{ id: 'x', name: 'Mine', easing: quad }])).toBe('Mine');
    expect(easeNameOf('easeIn')).toBeUndefined();
    expect(easeNameOf(curve)).toBeUndefined();
  });
});

describe('saved eases', () => {
  it('saves, replaces by name and deletes', () => {
    let p = saveEase(createProject(), '  Snappy ', curve, 'e1');
    expect(p.eases).toEqual([{ id: 'e1', name: 'Snappy', easing: curve }]);
    p = saveEase(p, 'snappy', { ...curve, p1: 0.5 }, 'e2');
    expect(p.eases).toHaveLength(1);
    expect(p.eases![0]).toMatchObject({ id: 'e1', name: 'snappy', easing: { p1: 0.5 } });
    p = deleteEase(p, 'e1');
    expect('eases' in p).toBe(false);
    expect(() => saveEase(createProject(), ' ', curve, 'x')).toThrow(/name/);
    expect(() => saveEase(createProject(), 'Bad', { ...curve, p1: 2 }, 'x')).toThrow();
  });

  it('isSavedEase rejects malformed entries', () => {
    expect(isSavedEase({ id: 'a', name: 'A', easing: curve })).toBe(true);
    expect(isSavedEase({ id: 'a', name: '', easing: curve })).toBe(false);
    expect(isSavedEase({ id: 'a', name: 'A', easing: 'easeIn' })).toBe(false);
    expect(isSavedEase({ id: 'a', name: 'A', easing: { ...curve, p2: Infinity } })).toBe(false);
    expect(isSavedEase(null)).toBe(false);
  });
});
