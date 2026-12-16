import { describe, it, expect } from 'vitest';
import { createProject, createVectorAsset } from '@savig/engine';
import type { Project } from '@savig/engine';
import { sanitizeBitmapFills } from './sanitizeBitmapFills';
import { migrateProjectWithReport } from './migrate';

const img = { id: 'img', kind: 'image' as const, name: 'P', mimeType: 'image/png' as const, dataUrl: 'data:image/png;base64,AA==', width: 2, height: 2 };
const withFill = (fill: unknown): Project => ({
  ...createProject(),
  assets: [img, { ...createVectorAsset('rect', { id: 'v' }), style: { fill: '#f00', stroke: 'none', strokeWidth: 0, fillBitmap: fill as never } }],
});
const fillOf = (p: Project) => {
  const v = p.assets.find((a) => a.id === 'v')!;
  return v.kind === 'vector' ? v.style.fillBitmap : undefined;
};

describe('sanitizeBitmapFills', () => {
  it('keeps a good fill unchanged (same object)', () => {
    const p = withFill({ imageId: 'img', scale: 2 });
    expect(sanitizeBitmapFills(p)).toBe(p);
  });
  it('drops malformed fills and fills of missing pictures', () => {
    expect(fillOf(sanitizeBitmapFills(withFill({ imageId: 'gone' })))).toBeUndefined();
    expect(fillOf(sanitizeBitmapFills(withFill({ imageId: 'img', scale: -1 })))).toBeUndefined();
    expect(fillOf(sanitizeBitmapFills(withFill('<script>')))).toBeUndefined();
  });
  it('drops default numbers and unknown keys', () => {
    expect(fillOf(sanitizeBitmapFills(withFill({ imageId: 'img', x: 0, scale: 1, rotation: 5, evil: 1 })))).toEqual({ imageId: 'img', rotation: 5 });
  });
  it('runs on load', () => {
    expect(fillOf(migrateProjectWithReport(withFill({ imageId: 'gone' })).project)).toBeUndefined();
  });
});
