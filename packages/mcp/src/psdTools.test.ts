import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '@savig/engine';
import { writePsd } from '../../services/src/import/psd/psdFixture';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const solid = (w: number, h: number) => new Uint8Array(w * h * 4).fill(200);

function psdFile() {
  const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-psd-'));
  const path = join(dir, 'Poster.psd');
  writeFileSync(path, writePsd({
    width: 40,
    height: 20,
    layers: [
      { name: 'Back', rect: { left: 0, top: 0, right: 40, bottom: 20 }, rgba: solid(40, 20) },
      { name: 'Title', rect: { left: 5, top: 5, right: 15, bottom: 10 }, rgba: solid(10, 5), keys: ['TySh'] },
    ],
  }));
  return { dir, path };
}

describe('mcp import_psd (roadmap 19)', () => {
  it('opens a .psd as the working project, with its warnings', () => {
    const { path } = psdFile();
    const s: Session = { project: createProject() };
    const r = runTool(s, 'import_psd', { path });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toContain('Opened the Photoshop document "Poster" (2 layer(s))');
    expect(textOf(r)).toContain('- Text layers were imported as pictures.');
    expect(s.project.meta).toMatchObject({ name: 'Poster', width: 40, height: 20 });
    expect(s.project.objects.find((o) => o.name === 'Title')!.base).toMatchObject({ x: 5, y: 5 });
    runTool(s, 'undo', {});
    expect(s.project.meta.name).not.toBe('Poster');
  });

  it('adds it as a symbol and instance; undo removes both', () => {
    const { path } = psdFile();
    const s: Session = { project: createProject() };
    const r = runTool(s, 'import_psd', { path, as: 'symbol', id: 'poster', x: 50, y: 60 });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toContain('symbol "psd-main"');
    expect(s.project.assets.find((a) => a.id === 'psd-main')).toMatchObject({ kind: 'symbol', name: 'Poster', width: 40, height: 20 });
    expect(s.project.objects.find((o) => o.id === 'poster')).toMatchObject({ anchorX: 20, anchorY: 10, base: { x: 30, y: 50 } });
    expect(textOf(runTool(s, 'import_psd', { path, as: 'symbol' }))).toContain('symbol "psd2-main"');
    runTool(s, 'undo', {});
    runTool(s, 'undo', {});
    expect(s.project.objects).toHaveLength(0);
    expect(s.project.assets).toHaveLength(0);
  });

  it('reports bad input', () => {
    const { dir } = psdFile();
    const s: Session = { project: createProject() };
    expect(runTool(s, 'import_psd', {}).isError).toBe(true);
    expect(textOf(runTool(s, 'import_psd', { path: '/no/such/file.psd' }))).toMatch(/cannot read/);
    const bad = join(dir, 'Bad.psd');
    writeFileSync(bad, 'not a photoshop file at all, sorry');
    expect(textOf(runTool(s, 'import_psd', { path: bad }))).toMatch(/not a Photoshop document/);
  });
});
