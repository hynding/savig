import { describe, expect, it } from 'vitest';
import { createProject, CAMERA_DEPTH_MIN, type SceneObject } from '@savig/engine';
import { migrateProjectWithReport } from './migrate';
import { sanitizeCameraDepth } from './sanitizeCameraDepth';

const obj = (extra: Record<string, unknown>): SceneObject => ({
  id: 'a', name: 'a', assetId: '', zOrder: 0, anchorX: 0, anchorY: 0,
  base: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 }, tracks: {}, ...extra,
} as SceneObject);

describe('sanitizeCameraDepth', () => {
  it('keeps valid values, clamps, and drops junk', () => {
    const p = { ...createProject(), objects: [
      obj({ id: 'ok', depth: 400, attachToCamera: true }),
      obj({ id: 'near', depth: -5000 }),
      obj({ id: 'bad', depth: 'far', attachToCamera: 'yes' }),
      obj({ id: 'nan', depth: Number.NaN }),
      obj({ id: 'plain' }),
    ] };
    const out = sanitizeCameraDepth(p).objects;
    expect(out[0]).toMatchObject({ depth: 400, attachToCamera: true });
    expect(out[1].depth).toBe(CAMERA_DEPTH_MIN);
    expect('depth' in out[2]).toBe(false);
    expect('attachToCamera' in out[2]).toBe(false);
    expect('depth' in out[3]).toBe(false);
    expect(out[0]).toBe(p.objects[0]);
    expect(out[4]).toBe(p.objects[4]);
  });

  it('runs on load', () => {
    const p = { ...createProject(), objects: [obj({ depth: 'x' })] };
    expect('depth' in migrateProjectWithReport(p).project.objects[0]).toBe(false);
  });
});
