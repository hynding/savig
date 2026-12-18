import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject } from '@savig/engine';
import { sanitizeDrivers } from './sanitizeDrivers';
import { migrateProjectWithReport } from './migrate';

describe('sanitizeDrivers', () => {
  it('leaves a project without drivers or tables alone', () => {
    const p = createProject();
    expect(sanitizeDrivers(p)).toBe(p);
  });

  it('cleans data tables and drops malformed ones', () => {
    const p = createProject();
    p.assets = [
      { id: 'd', kind: 'data', name: 'D', columns: ['a', 'b'], rows: [[1, 'x', 'extra'], [Infinity, { evil: 1 }], 'bad'] } as never,
      { id: 'bad', kind: 'data', name: 'B', columns: [1], rows: [] } as never,
    ];
    expect(sanitizeDrivers(p).assets).toEqual([{ id: 'd', kind: 'data', name: 'D', columns: ['a', 'b'], rows: [[1, 'x'], [null, null]] }]);
  });

  it('keeps valid drivers, drops the rest, clamps audio levels', () => {
    const o = createSceneObject('a', { id: 'o' });
    (o as unknown as Record<string, unknown>).drivers = {
      x: { source: { kind: 'data', assetId: 'd', column: 'a', every: -1, easing: 'wobble' }, scale: 2, smoothing: Infinity },
      y: { source: { kind: 'audio', start: 0, fps: 30, levels: [2, -1, 'x', 0.5] }, mode: 'add', under: [{ time: 0, value: 1, easing: 'linear' }] },
      fill: { source: { kind: 'data', assetId: 'd', column: 'a' } },
      opacity: { source: { kind: 'video' } },
    };
    const p = createProject();
    p.objects = [o];
    expect(sanitizeDrivers(p).objects[0].drivers).toEqual({
      x: { source: { kind: 'data', assetId: 'd', column: 'a' }, scale: 2 },
      y: { source: { kind: 'audio', start: 0, fps: 30, levels: [1, 0, 0, 0.5] }, mode: 'add', under: [{ time: 0, value: 1, easing: 'linear' }] },
    });
  });

  it('runs on load and upgrades 13.0.0 files', () => {
    const p = createProject() as unknown as { meta: Record<string, unknown> };
    p.meta.format = '13.0.0';
    expect(migrateProjectWithReport(p).report).toMatchObject({ fileFormat: '13.0.0', status: 'upgraded', steps: ['13.1.0', '13.2.0', '13.3.0', '13.4.0', '13.5.0', '13.6.0', '13.7.0', '13.8.0', '13.9.0', '13.10.0', '13.11.0', '13.12.0', '13.13.0', '13.14.0', '13.15.0', '13.16.0', '13.17.0', '13.18.0', '13.19.0'] });
  });
});
