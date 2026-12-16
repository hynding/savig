import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { writePsd } from '../../services/src/import/psd/psdFixture';
import { importPsdInto, openPsd } from './psd';

const bytes = writePsd({
  width: 20,
  height: 10,
  layers: [{ name: 'Dot', rect: { left: 2, top: 3, right: 6, bottom: 7 }, rgba: new Uint8Array(64).fill(255) }],
});

describe('Photoshop import for agents (roadmap 19)', () => {
  it('opens a document', () => {
    const { project, warnings } = openPsd(bytes, { name: 'Dot' });
    expect(warnings).toEqual([]);
    expect(project.meta).toMatchObject({ name: 'Dot', width: 20, height: 10 });
    expect(project.objects[0]).toMatchObject({ name: 'Dot', base: { x: 2, y: 3 } });
  });

  it('adds a symbol and places its canvas centre', () => {
    const base = createProject({ width: 100, height: 100 });
    const r = importPsdInto(base, bytes, { id: 'dot', x: 40 });
    expect(r.symbolId).toBe('psd-main');
    expect(r.project.objects.find((o) => o.id === 'dot')).toMatchObject({ anchorX: 10, anchorY: 5, base: { x: 30, y: 45 } });
    expect(r.project.assets.map((a) => a.kind)).toEqual(['image', 'symbol']);
    expect(() => importPsdInto(r.project, bytes, { id: 'dot' })).toThrow(/is taken/);
  });
});
