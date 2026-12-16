import { describe, expect, it } from 'vitest';
import { createProject, createVectorAsset, type VectorAsset } from '@savig/engine';
import { sanitizeStrokeScale } from './sanitizeStrokeScale';

describe('sanitizeStrokeScale', () => {
  it('keeps known modes and drops unknown ones', () => {
    const ok = createVectorAsset('rect', { id: 'a', style: { fill: '#f00', stroke: '#000', strokeWidth: 2, strokeScale: 'none' } });
    const bad = createVectorAsset('rect', { id: 'b', style: { fill: '#f00', stroke: '#000', strokeWidth: 2, strokeScale: 'sideways' as never } });
    const p = { ...createProject(), assets: [ok, bad] };
    const out = sanitizeStrokeScale(p);
    expect(out.assets[0]).toBe(ok);
    expect((out.assets[1] as VectorAsset).style.strokeScale).toBeUndefined();
    const plain = { ...createProject(), assets: [createVectorAsset('rect', { id: 'c' })] };
    expect(sanitizeStrokeScale(plain)).toBe(plain);
  });
});
