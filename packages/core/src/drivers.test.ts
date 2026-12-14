import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { addDataTable, addRect, bindAudioDriver, bindDataDriver, compileShort, decompileProject, describeProject, getTemplate, setDataTable, setKeyframe, unbindDriver, validateProject } from './index';

function wav(samples: number[], sampleRate = 10): Uint8Array {
  const size = samples.length * 2;
  const b = new Uint8Array(44 + size);
  const dv = new DataView(b.buffer);
  const w = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  w(0, 'RIFF'); dv.setUint32(4, 36 + size, true); w(8, 'WAVE'); w(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * 2, true); dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, size, true);
  samples.forEach((v, i) => dv.setInt16(44 + i * 2, Math.round(v * 32767), true));
  return b;
}

function base() {
  let p = createProject({ fps: 10 });
  ({ project: p } = addRect(p, { id: 'bar', x: 0, y: 0, width: 10, height: 10 }));
  ({ project: p } = addDataTable(p, { id: 'sales', text: 'year,units\n2020,1\n2021,3\n', fileName: 'dir/sales.csv' }));
  return p;
}
const keys = (p: ReturnType<typeof createProject>, prop: 'y' | 'height' | 'opacity' = 'y') => p.objects.find((o) => o.id === 'bar')!.tracks[prop]?.map((k) => [k.time, k.value]);

describe('core drivers (roadmap 16)', () => {
  it('adds a table from text, columns + rows, and refuses a taken id', () => {
    const p = base();
    expect(p.assets.find((a) => a.id === 'sales')).toEqual({ id: 'sales', kind: 'data', name: 'sales', columns: ['year', 'units'], rows: [[2020, 1], [2021, 3]], fileName: 'sales.csv' });
    const q = addDataTable(p, { columns: ['a'], rows: [[1], ['x']] });
    expect(q.project.assets.find((a) => a.id === q.id)).toMatchObject({ name: 'Data', columns: ['a'], rows: [[1], ['x']] });
    expect(() => addDataTable(p, { id: 'sales', columns: ['a'], rows: [] })).toThrow(/taken/);
    expect(() => addDataTable(p, {})).toThrow(/needs/);
  });

  it('binds a column, re-bakes on setDataTable, and unbinds', () => {
    let p = bindDataDriver(base(), 'bar', 'y', { table: 'sales', column: 'units', every: 1, scale: 10, offset: 5 });
    expect(keys(p)).toEqual([[0, 15], [1, 35]]);
    p = setDataTable(p, 'sales', { columns: ['units'], rows: [[2]] });
    expect(keys(p)).toEqual([[0, 25]]);
    expect(validateProject(p).filter((i) => i.code === 'driver-missing-source')).toEqual([]);
    p = setDataTable(p, 'sales', { columns: ['other'], rows: [[2]] });
    expect(validateProject(p).find((i) => i.code === 'driver-missing-source')?.message).toContain('missing column "units"');
    p = unbindDriver(p, 'bar', 'y', { restore: true });
    expect(keys(p)).toBeUndefined();
    expect(() => unbindDriver(p, 'bar', 'y')).toThrow(/no driver/);
  });

  it('refuses unknown tables, columns, objects and properties', () => {
    const p = base();
    expect(() => bindDataDriver(p, 'bar', 'y', { table: 'nope', column: 'units' })).toThrow(/no data table/);
    expect(() => bindDataDriver(p, 'bar', 'y', { table: 'sales', column: 'nope' })).toThrow(/has no column "nope"/);
    expect(() => bindDataDriver(p, 'ghost', 'y', { table: 'sales', column: 'units' })).toThrow(/no object/);
    expect(() => bindDataDriver(p, 'bar', 'fill' as 'y', { table: 'sales', column: 'units' })).toThrow(/can't be driven/);
    expect(() => bindDataDriver(p, 'bar', 'y', { table: 'sales', column: 'units', mode: 'mix' as 'add' })).toThrow(/replace/);
  });

  it('binds WAV loudness normalised to the peak', () => {
    // 10 Hz audio at 10 fps: one sample a frame.
    const p = bindAudioDriver(base(), 'bar', 'opacity', { wav: wav([0, 0.25, 0.5, 0.25]), start: 1 });
    expect(keys(p, 'opacity')).toEqual([[1, 0], [1.2, 1], [1.3, 0.5]]);
    expect(() => bindAudioDriver(base(), 'bar', 'opacity', {})).toThrow(/wav/);
  });

  it('describes drivers and tables', () => {
    const p = bindDataDriver(base(), 'bar', 'y', { table: 'sales', column: 'units', scale: 2 });
    const text = describeProject(p);
    expect(text).toContain('y<=sales:units(x2)');
    expect(text).toContain('Data tables: sales "sales" 2 rows [year, units]');
  });

  it('round-trips drivers through the DSL, keeping the own keys for mode "add"', () => {
    let p = setKeyframe(base(), { objectId: 'bar', property: 'y', time: 0, value: 100 });
    p = setKeyframe(p, { objectId: 'bar', property: 'y', time: 2, value: 200 });
    p = bindDataDriver(p, 'bar', 'y', { table: 'sales', column: 'units', every: 1, mode: 'add' });
    const doc = decompileProject(p);
    expect(doc.data).toEqual([{ id: 'sales', name: 'sales', columns: ['year', 'units'], rows: [[2020, 1], [2021, 3]] }]);
    const bar = doc.objects!.find((o) => o.id === 'bar') as { animate?: Record<string, unknown[]>; drivers?: unknown };
    expect(bar.animate?.y).toHaveLength(2);
    expect(bar.drivers).toEqual({ y: { data: 'sales', column: 'units', every: 1, mode: 'add' } });
    const again = compileShort(doc);
    expect(again.objects.find((o) => o.id === 'bar')!.tracks.y).toEqual(p.objects.find((o) => o.id === 'bar')!.tracks.y);
  });

  it('compiles audio drivers from the DSL', () => {
    const p = compileShort({
      meta: { fps: 10 },
      objects: [{ type: 'rect', id: 'b', x: 0, y: 0, width: 10, height: 10, drivers: { opacity: { audio: { fps: 10, levels: [0, 1, 0] }, scale: 0.5 } } }],
    });
    expect(p.objects[0].tracks.opacity!.map((k) => k.value)).toEqual([0, 0.5, 0]);
    expect(() => compileShort({ objects: [{ type: 'rect', id: 'b', x: 0, y: 0, width: 1, height: 1, drivers: { y: { scale: 1 } } }] })).toThrow(/data \+ column/);
  });

  it('ships a bar-chart template driven by a table', () => {
    const p = getTemplate('data-bar-chart')!.build();
    expect(validateProject(p).filter((i) => i.severity === 'error')).toEqual([]);
    expect(p.objects.find((o) => o.id === 'north')!.tracks.scaleY!.map((k) => k.value)).toEqual([0.4, 0.65, 0.8, 0.9500000000000001]);
  });
});
