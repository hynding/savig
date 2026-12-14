import { beforeEach, describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createVectorAsset, type DataAsset } from '@savig/engine';
import { store } from '@savig/editor-state';
import { dataDriverFromForm, dataTableVM, drivableFor, driversVM, shaping } from './drivers';

const table: DataAsset = { id: 'tbl', kind: 'data', name: 'Sales', columns: ['year', 'units'], rows: [[2020, 1], [2021, null]] };

describe('drivers view-models (roadmap 16)', () => {
  beforeEach(() => {
    const rect = createVectorAsset('rect', { id: 'r' });
    const p = createProject();
    p.assets = [rect, table, { id: 'au', kind: 'audio', name: 'beat.wav', mimeType: 'audio/wav' }];
    p.objects = [createSceneObject('r', { id: 'bar' })];
    p.audioClips = [{ id: 'clip', assetId: 'au', startTime: 1, inPoint: 0, volume: 1 } as never];
    store.getState().setProject(p);
  });

  it('lists drivable properties, sources and bound drivers', () => {
    store.getState().bindDriver('bar', 'height', { source: { kind: 'data', assetId: 'tbl', column: 'units' }, scale: 2 });
    const vm = driversVM(store.getState(), 'bar')!;
    expect(vm.items).toEqual([{ property: 'height', label: 'Height', source: 'Sales: units', scale: 2, offset: 0, smoothing: 0, mode: 'replace', missing: false }]);
    expect(vm.properties.find((p) => p.property === 'height')).toMatchObject({ driven: true });
    expect(vm.properties.map((p) => p.property)).toContain('cornerRadius');
    expect(vm.sources.map((s) => s.label)).toEqual(['Sales: year', 'Sales: units', 'beat.wav @ 1.00s loudness']);
    expect(driversVM(store.getState(), 'nope')).toBeNull();
    expect(dataTableVM(store.getState(), 'tbl')).toMatchObject({ name: 'Sales', total: 2, usedBy: 1, rows: [['2020', '1'], ['2021', '']] });
  });

  it('builds a data driver from the form, leaving defaults out', () => {
    expect(dataDriverFromForm({ property: 'y', source: 'data:tbl:units', scale: 1, offset: 0, smoothing: 0, mode: 'replace', every: 0.5, easing: 'easeOut' })).toEqual({
      source: { kind: 'data', assetId: 'tbl', column: 'units', every: 0.5, easing: 'easeOut' },
    });
    expect(dataDriverFromForm({ property: 'y', source: 'data:tbl:a:b', scale: 2, offset: 1, smoothing: 0.2, mode: 'add', every: 1, timeColumn: 'year' })).toEqual({
      source: { kind: 'data', assetId: 'tbl', column: 'a:b', timeColumn: 'year' }, scale: 2, offset: 1, smoothing: 0.2, mode: 'add',
    });
    expect(dataDriverFromForm({ property: 'y', source: 'audio:clip', scale: 1, offset: 0, smoothing: 0, mode: 'replace' })).toBeNull();
    expect(shaping({ scale: 1, offset: 0, smoothing: 0, mode: 'replace' })).toEqual({});
  });

  it('offers only transform properties on a non-shape', () => {
    expect(drivableFor(createSceneObject('x'), undefined)).toEqual(['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity', 'skewX', 'skewY', 'rotationX', 'rotationY']);
  });
});
