import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset } from './project';
import { bakeDriverKeys, bakeProjectDrivers, bindDriver, cellNumber, dataSourcePoints, driverDataAssetIds, isDrivableProperty, unbindDriver } from './drivers';
import { sampleObject } from './sample';
import { interpolate } from './interpolate';
import type { DataAsset, PropertyDriver } from './types';

const table: DataAsset = {
  id: 'sales', kind: 'data', name: 'Sales',
  columns: ['year', 'units', 'label'],
  rows: [[2020, 10, 'a'], [2021, 'n/a', 'b'], [2022, 30, 'c'], [2023, '40', 'd']],
};
const obj = () => createSceneObject('a', { id: 'bar' });

describe('drivers: reading data', () => {
  it('reads numbers from cells', () => {
    expect([cellNumber(3), cellNumber(' 4.5 '), cellNumber('-1e2'), cellNumber('n/a'), cellNumber(null), cellNumber(NaN)]).toEqual([3, 4.5, -100, null, null, null]);
  });

  it('places rows every `every` seconds from `start`, skipping non-numbers', () => {
    expect(dataSourcePoints(table, { kind: 'data', assetId: 'sales', column: 'units', every: 0.5, start: 1 }, 30)).toEqual([
      { time: 1, value: 10 }, { time: 2, value: 30 }, { time: 2.5, value: 40 },
    ]);
    // Default: one row per frame.
    expect(dataSourcePoints(table, { kind: 'data', assetId: 'sales', column: 'units' }, 10)!.map((p) => p.time)).toEqual([0, 0.2, 0.30000000000000004]);
    expect(dataSourcePoints(table, { kind: 'data', assetId: 'sales', column: 'nope' }, 10)).toBeNull();
  });

  it('places rows by a time column, sorted, a repeated time keeping the last', () => {
    const t: DataAsset = { ...table, columns: ['t', 'v'], rows: [[2, 20], [0, 0], [1, 5], [1, 10]] };
    expect(dataSourcePoints(t, { kind: 'data', assetId: 'sales', column: 'v', timeColumn: 't' }, 30)).toEqual([
      { time: 0, value: 0 }, { time: 1, value: 10 }, { time: 2, value: 20 },
    ]);
  });
});

describe('drivers: baking', () => {
  const data = (over: Partial<PropertyDriver> = {}): PropertyDriver => ({ source: { kind: 'data', assetId: 'sales', column: 'units', every: 1, easing: 'easeInOut' }, ...over });

  it('bakes one key per row with scale, offset and the row easing', () => {
    const keys = bakeDriverKeys(obj(), 'height', data({ scale: 2, offset: 5 }), [table], 30)!;
    expect(keys).toEqual([
      { time: 0, value: 25, easing: 'easeInOut' }, { time: 2, value: 65, easing: 'easeInOut' }, { time: 3, value: 85, easing: 'easeInOut' },
    ]);
    expect(bakeDriverKeys(obj(), 'height', data({ source: { kind: 'data', assetId: 'gone', column: 'units' } }), [table], 30)).toBeNull();
  });

  it('bakes audio levels per frame, simplifying straight runs, raw rotation', () => {
    const d: PropertyDriver = { source: { kind: 'audio', start: 1, fps: 10, levels: [0, 0.5, 1, 1, 1, 0] }, scale: 90 };
    const keys = bakeDriverKeys(obj(), 'rotation', d, [], 10)!;
    expect(keys.map((k) => [Math.round(k.time * 10) / 10, k.value])).toEqual([[1, 0], [1.2, 90], [1.4, 90], [1.5, 0]]);
    expect(keys.every((k) => k.rotationMode === 'raw')).toBe(true);
  });

  it('smooths with a moving average', () => {
    const d: PropertyDriver = { source: { kind: 'audio', start: 0, fps: 10, levels: [0, 0, 1, 0, 0] }, smoothing: 0.3 };
    const keys = bakeDriverKeys(obj(), 'opacity', d, [], 10)!;
    // A 0.3 s window at 10 fps averages three frames.
    expect([0, 0.1, 0.2, 0.3, 0.4].map((t) => interpolate(keys, t))).toEqual([0, 1 / 3, 1 / 3, 1 / 3, 0].map((v) => expect.closeTo(v)));
  });

  it("'add' adds to the property's own keys", () => {
    const o = { ...obj(), tracks: { y: [{ time: 0, value: 100, easing: 'linear' as const }, { time: 1, value: 200, easing: 'linear' as const }] } };
    const bound = bindDriver(o, 'y', { source: { kind: 'audio', start: 0, fps: 10, levels: [0, 1] }, scale: 10, mode: 'add' }, [], 10);
    expect(bound.drivers!.y!.under).toHaveLength(2);
    expect(sampleObject(bound, 0).y).toBe(100);
    expect(sampleObject(bound, 0.1).y).toBeCloseTo(120);
    expect(sampleObject(bound, 1).y).toBeCloseTo(210);
    // Re-binding keeps the keys from before the first binding.
    const again = bindDriver(bound, 'y', { source: { kind: 'audio', start: 0, fps: 10, levels: [0, 0] }, mode: 'add' }, [], 10);
    expect(again.drivers!.y!.under).toEqual(o.tracks.y);
    expect(unbindDriver(again, 'y', { restore: true }).tracks.y).toEqual(o.tracks.y);
    const kept = unbindDriver(again, 'y');
    expect(kept.drivers).toBeUndefined();
    expect(kept.tracks.y).toEqual(again.tracks.y);
  });

  it('re-bakes every list of a project when a table changes, and is a no-op otherwise', () => {
    const bound = bindDriver(obj(), 'height', data(), [table], 30);
    let p = createProject();
    p = { ...p, assets: [table, createSymbolAsset({ id: 'sym', objects: [{ ...bound, id: 'inner' }] })], objects: [bound] };
    expect(bakeProjectDrivers(p)).toBe(p);
    const edited = { ...p, assets: [{ ...table, rows: [[2020, 1, 'a']] }, p.assets[1]] };
    const out = bakeProjectDrivers(edited);
    expect(out.objects[0].tracks.height).toEqual([{ time: 0, value: 1, easing: 'easeInOut' }]);
    const sym = out.assets[1];
    expect(sym.kind === 'symbol' && sym.objects[0].tracks.height).toEqual([{ time: 0, value: 1, easing: 'easeInOut' }]);
    expect([...driverDataAssetIds(out)]).toEqual(['sales']);
  });

  it('knows which properties take drivers', () => {
    expect(['x', 'opacity', 'height', 'sides'].every(isDrivableProperty)).toBe(true);
    expect(isDrivableProperty('fill')).toBe(false);
  });
});
