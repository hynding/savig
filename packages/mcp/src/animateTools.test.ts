import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

const BALL = '<DOMSymbolItem name="Ball"><timeline><DOMTimeline><layers><DOMLayer name="L"><frames><DOMFrame index="0"><elements>' +
  '<DOMOvalObject x="0" y="0" objectWidth="20" objectHeight="20"><fill><SolidColor color="#E76F51"/></fill></DOMOvalObject>' +
  '</elements></DOMFrame></frames></DOMLayer></layers></DOMTimeline></timeline></DOMSymbolItem>';
const inst = (tx: number) => `<DOMSymbolInstance libraryItemName="Ball"><matrix><Matrix tx="${tx}" ty="40"/></matrix></DOMSymbolInstance>`;
const DOC = '<DOMDocument width="200" height="100" frameRate="12"><symbols><Include href="Ball.xml"/></symbols><timelines><DOMTimeline name="S"><layers>' +
  `<DOMLayer name="Ball"><frames><DOMFrame index="0" duration="12" tweenType="motion"><elements>${inst(10)}</elements></DOMFrame>` +
  `<DOMFrame index="12"><elements>${inst(170)}</elements></DOMFrame></frames></DOMLayer>` +
  '<DOMLayer name="Notes"><frames><DOMFrame index="0" soundName="beep.wav"><elements/></DOMFrame></frames></DOMLayer>' +
  '</layers></DOMTimeline></timelines></DOMDocument>';

function files() {
  const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-fla-'));
  const fla = join(dir, 'Bounce.fla');
  writeFileSync(fla, zipSync({ 'DOMDocument.xml': strToU8(DOC), 'LIBRARY/Ball.xml': strToU8(BALL) }));
  const folder = join(dir, 'Bounce XFL');
  mkdirSync(join(folder, 'LIBRARY'), { recursive: true });
  writeFileSync(join(folder, 'DOMDocument.xml'), DOC);
  writeFileSync(join(folder, 'LIBRARY', 'Ball.xml'), BALL);
  writeFileSync(join(folder, 'Bounce XFL.xfl'), 'PROXY-CS5');
  return { dir, fla, folder };
}

describe('mcp import_animate (roadmap 18)', () => {
  it('opens a .fla as the working project, its tween and warnings included', () => {
    const { fla } = files();
    const s: Session = { project: createProject() };
    const r = runTool(s, 'import_animate', { path: fla });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toContain('Opened the Animate document "Bounce"');
    expect(textOf(r)).toContain('- Sounds are not imported yet.');
    expect(s.project.meta).toMatchObject({ name: 'Bounce', width: 200, fps: 12 });
    expect(s.project.objects.some((o) => o.tracks.x?.length === 2)).toBe(true);
    runTool(s, 'undo', {});
    expect(s.project.meta.name).not.toBe('Bounce');
  });

  it('adds an XFL folder (or its .xfl file) as a symbol and instance; undo removes both', () => {
    const { folder } = files();
    const s: Session = { project: createProject() };
    const r = runTool(s, 'import_animate', { path: folder, as: 'symbol', id: 'bounce', x: 50, y: 60 });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toContain('symbol "fla-main"');
    const symbol = s.project.assets.find((a) => a.id === 'fla-main');
    expect(symbol).toMatchObject({ kind: 'symbol', name: 'Bounce XFL', width: 200, height: 100 });
    expect(s.project.objects.find((o) => o.id === 'bounce')).toMatchObject({ anchorX: 100, anchorY: 50, base: { x: -50, y: 10 } });
    // A second import gets its own prefix.
    const again = runTool(s, 'import_animate', { path: join(folder, 'Bounce XFL.xfl'), as: 'symbol' });
    expect(textOf(again)).toContain('symbol "fla2-main"');
    runTool(s, 'undo', {});
    runTool(s, 'undo', {});
    expect(s.project.objects).toHaveLength(0);
    expect(s.project.assets).toHaveLength(0);
  });

  it('reports bad input', () => {
    const { dir } = files();
    const s: Session = { project: createProject() };
    expect(runTool(s, 'import_animate', {}).isError).toBe(true);
    expect(textOf(runTool(s, 'import_animate', { path: '/no/such/file.fla' }))).toMatch(/cannot read/);
    const old = join(dir, 'Old.fla');
    writeFileSync(old, new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]));
    expect(textOf(runTool(s, 'import_animate', { path: old }))).toMatch(/CS4 or earlier/);
    const sandboxed: Session = { project: createProject(), sandbox: { readRoots: ['/nowhere'], writeRoots: ['/nowhere'] } };
    expect(textOf(runTool(sandboxed, 'import_animate', { path: join(dir, 'Bounce.fla') }))).toMatch(/outside the folders/);
  });
});
