// Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers): the store verbs and the
// re-bake in commit.
import { beforeEach, expect, it } from 'vitest';
import { createProject, createSceneObject, type DataAsset, type PropertyDriver } from '@savig/engine';
import { store } from './store';

const st = () => store.getState();
const table = (rows: DataAsset['rows']): DataAsset => ({ id: 'tbl', kind: 'data', name: 'Sales', columns: ['units'], rows });
const driver: PropertyDriver = { source: { kind: 'data', assetId: 'tbl', column: 'units', every: 1 }, scale: 10 };
const yKeys = () => st().history.present.objects[0].tracks.y?.map((k) => [k.time, k.value]);

beforeEach(() => {
  const p = createProject({ fps: 10 });
  p.objects = [createSceneObject('a', { id: 'bar' })];
  st().setProject(p);
  st().addDataTable(table([[1], [2], [3]]));
});

it('binds in one undo step and bakes keys', () => {
  st().bindDriver('bar', 'y', driver);
  expect(yKeys()).toEqual([[0, 10], [1, 20], [2, 30]]);
  expect(st().historyLabels.present).toBe('Bind driver');
  st().undo();
  expect(st().history.present.objects[0].drivers).toBeUndefined();
});

it('re-bakes every driven property when the table is re-imported', () => {
  st().bindDriver('bar', 'y', driver);
  st().reimportDataTable('tbl', { columns: ['units'], rows: [[5], [6]], fileName: 'new.csv' });
  expect(yKeys()).toEqual([[0, 50], [1, 60]]);
  const t = st().history.present.assets.find((a) => a.id === 'tbl') as DataAsset;
  expect(t.fileName).toBe('new.csv');
  st().reimportDataTable('tbl', { columns: ['other'], rows: [[1]] });
  // The column is gone: the track keeps its last bake.
  expect(yKeys()).toEqual([[0, 50], [1, 60]]);
  expect(st().toasts.some((t) => /no longer there: units/.test(t.message))).toBe(true);
});

it('a hand edit to a driven track snaps back; other edits leave it alone', () => {
  st().bindDriver('bar', 'y', driver);
  const obj = st().history.present.objects[0];
  st().commit({ ...st().history.present, objects: [{ ...obj, tracks: { ...obj.tracks, y: [{ time: 0, value: 999, easing: 'linear' }] } }] });
  expect(yKeys()).toEqual([[0, 10], [1, 20], [2, 30]]);
});

it('re-bakes when the fps changes (rows every frame)', () => {
  st().bindDriver('bar', 'y', { source: { kind: 'data', assetId: 'tbl', column: 'units' } });
  expect(yKeys()!.map(([t]) => t)).toEqual([0, 0.1, 0.2]);
  const p = st().history.present;
  st().commit({ ...p, meta: { ...p.meta, fps: 5 } });
  expect(yKeys()!.map(([t]) => t)).toEqual([0, 0.2, 0.4]);
});

it('unbinds keeping the baked keys, or restoring its own', () => {
  const p = st().history.present;
  st().commit({ ...p, objects: [{ ...p.objects[0], tracks: { y: [{ time: 0, value: 7, easing: 'linear' }] } }] });
  st().bindDriver('bar', 'y', driver);
  st().unbindDriver('bar', 'y');
  expect(st().history.present.objects[0].drivers).toBeUndefined();
  expect(yKeys()).toEqual([[0, 10], [1, 20], [2, 30]]);
  st().undo();
  st().unbindDriver('bar', 'y', { restore: true });
  expect(yKeys()).toEqual([[0, 7]]);
});

it("refuses to delete a table that drives something, and never draws one", () => {
  st().bindDriver('bar', 'y', driver);
  st().deleteAsset('tbl');
  expect(st().history.present.assets.some((a) => a.id === 'tbl')).toBe(true);
  const n = st().history.present.objects.length;
  st().addObject('tbl');
  expect(st().history.present.objects).toHaveLength(n);
});
