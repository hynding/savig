import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION, SAVIG_VERSION, createProject, type Project } from '@savig/engine';
import { SavigLoadError } from '../errors';
import { loadSavig, loadSavigSession, saveSavig, saveSavigSession } from './savig';

function file(): { project: Project; binaries: Record<string, Uint8Array> } {
  const project = createProject({ name: 'Persisted' });
  project.assets.push({ id: 'b0b0b0b0', kind: 'audio', name: 'a.mp3', mimeType: 'audio/mpeg' });
  return { project, binaries: { b0b0b0b0: new Uint8Array([9, 8, 7]) } };
}

describe('savig persistence', () => {
  it('round-trips a project and its binaries', () => {
    const loaded = loadSavig(saveSavig(file()));
    expect(loaded.project.meta.name).toBe('Persisted');
    expect(loaded.binaries.b0b0b0b0).toEqual(new Uint8Array([9, 8, 7]));
  });

  it('preserves assets and clips', () => {
    const original = file();
    original.project.audioClips.push({ id: 'c1', assetId: 'b0b0b0b0', startTime: 1, inPoint: 0, outPoint: 2, volume: 0.5 });
    const loaded = loadSavig(saveSavig(original));
    expect(loaded.project.audioClips).toHaveLength(1);
    expect(loaded.project.audioClips[0].volume).toBe(0.5);
  });

  it('preserves a shape keyframe morph mode across save/load', () => {
    const f = file();
    f.project.objects.push({
      id: 'o1',
      name: 'morpher',
      assetId: 'b0b0b0b0',
      zOrder: 0,
      anchorX: 0,
      anchorY: 0,
      base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
      tracks: {},
      shapeTrack: [
        { time: 0, path: { nodes: [{ anchor: { x: 0, y: 0 } }], closed: true }, easing: 'linear', morph: 'resampled' },
        { time: 1, path: { nodes: [{ anchor: { x: 5, y: 5 } }], closed: true }, easing: 'linear' },
      ],
    });
    const loaded = loadSavig(saveSavig(f));
    const morpher = loaded.project.objects.find((o) => o.id === 'o1')!;
    expect(morpher.shapeTrack![0].morph).toBe('resampled');
    expect(morpher.shapeTrack![1].morph).toBeUndefined();
  });

  it('preserves a parametric primitive spec across save/load', () => {
    const f = file();
    f.project.assets.push({
      id: 'v1',
      kind: 'vector',
      name: 'Path 1',
      shapeType: 'path',
      style: { fill: 'none', stroke: '#000000', strokeWidth: 2 },
      path: { nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 10, y: 0 } }, { anchor: { x: 5, y: 8 } }], closed: true },
      primitive: { kind: 'star', cx: 5, cy: 4, radius: 8, rotation: 0, points: 5, innerRatio: 0.5, cornerRadius: 3 },
    });
    const loaded = loadSavig(saveSavig(f));
    const asset = loaded.project.assets.find((a) => a.id === 'v1')!;
    expect(asset.kind).toBe('vector');
    const prim = (asset as Extract<typeof asset, { kind: 'vector' }>).primitive!;
    expect(prim).toEqual({ kind: 'star', cx: 5, cy: 4, radius: 8, rotation: 0, points: 5, innerRatio: 0.5, cornerRadius: 3 });
  });

  it('round-trips a group container + its children (isGroup/parentId; additive, no version bump)', () => {
    const f = file();
    f.project.objects.push({
      id: 'grp', name: 'Group', assetId: '', isGroup: true, zOrder: 2,
      anchorX: 5, anchorY: 5, base: { x: 1, y: 2, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {},
    });
    const child = (id: string) => ({
      id, name: id, assetId: 'b0b0b0b0', parentId: 'grp', zOrder: 0,
      anchorX: 0, anchorY: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {},
    });
    f.project.objects.push(child('o1'), child('o2'));
    const loaded = loadSavig(saveSavig(f));
    expect(loaded.project.objects.find((o) => o.id === 'grp')!.isGroup).toBe(true);
    expect(loaded.project.objects.filter((o) => o.parentId === 'grp')).toHaveLength(2);
  });

  it('throws SavigLoadError when project.json is missing', () => {
    const bogus = zipSync({ 'notes.txt': strToU8('hi') });
    expect(() => loadSavig(bogus)).toThrow(SavigLoadError);
  });

  it('stamps the file format and app version on save, and reports them on load', () => {
    const bytes = saveSavig(file());
    const raw = JSON.parse(strFromU8(unzipSync(bytes)['project.json'])) as Project;
    expect(raw.meta).toMatchObject({ version: 13, format: FORMAT_VERSION, savedWith: SAVIG_VERSION });
    const loaded = loadSavig(bytes);
    expect(loaded.versionReport).toMatchObject({ fileFormat: FORMAT_VERSION, savedWith: SAVIG_VERSION, status: 'current' });
    expect('format' in loaded.project.meta).toBe(false);
  });

  it('reports an upgrade when it opens a format 12 file', () => {
    const p = createProject();
    p.meta.version = 12;
    const loaded = loadSavig(zipSync({ 'project.json': strToU8(JSON.stringify(p)) }));
    expect(loaded.versionReport).toMatchObject({ fileFormat: '12.0.0', status: 'upgraded', steps: ['13.0.0', '13.1.0', '13.2.0', '13.3.0', '13.4.0', '13.5.0', '13.6.0', '13.7.0', '13.8.0', '13.9.0', '13.10.0', '13.11.0', '13.12.0', '13.13.0', '13.14.0', '13.15.0', '13.16.0', '13.17.0', '13.18.0', '13.19.0'] });
    expect(loaded.project.meta.version).toBe(13);
  });
});

describe('autosave sessions (document tabs)', () => {
  it('round-trips several documents with the active one readable as a plain .savig', () => {
    const a = { project: createProject({ name: 'A' }), binaries: {} };
    const b = { project: createProject({ name: 'B' }), binaries: { snd: new Uint8Array([1, 2]) } };
    const c = { project: createProject({ name: 'C' }), binaries: {} };
    const bytes = saveSavigSession([a, b, c], 1);
    expect(loadSavig(bytes).project.meta.name).toBe('B');
    const s = loadSavigSession(bytes);
    expect(s.docs.map((d) => d.project.meta.name)).toEqual(['A', 'B', 'C']);
    expect(s.active).toBe(1);
    expect(s.docs[1].binaries.snd).toEqual(new Uint8Array([1, 2]));
  });
  it('is a plain .savig for one document', () => {
    const a = { project: createProject({ name: 'A' }), binaries: {} };
    expect(saveSavigSession([a], 0)).toEqual(saveSavig(a));
    expect(loadSavigSession(saveSavig(a))).toMatchObject({ active: 0, docs: [{ project: { meta: { name: 'A' } } }] });
  });
});
