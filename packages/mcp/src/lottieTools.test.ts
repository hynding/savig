import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const LOTTIE = {
  v: '5.7.0', fr: 30, ip: 0, op: 45, w: 200, h: 100, nm: 'Box anim', ddd: 0, assets: [],
  layers: [{
    ddd: 0, ind: 1, ty: 4, nm: 'Box', sr: 1, ip: 0, op: 45, st: 0, bm: 0, ao: 0,
    ks: { a: { a: 0, k: [0, 0] }, p: { a: 1, k: [{ t: 0, s: [20, 50], o: { x: [0.4], y: [0] }, i: { x: [0.6], y: [1] } }, { t: 45, s: [180, 50] }] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
    shapes: [
      { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [40, 40] }, r: { a: 0, k: 0 } },
      { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
    ],
  }],
};
const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

describe('mcp import_lottie (roadmap 16)', () => {
  it('adds a Lottie file as a symbol and instance; undo removes both', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-lottie-'));
    const path = join(dir, 'box.json');
    writeFileSync(path, JSON.stringify(LOTTIE));
    const s: Session = { project: createProject() };
    const r = runTool(s, 'import_lottie', { path, id: 'box' });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toContain('symbol "lottie-symbol"');
    expect(s.project.assets.find((a) => a.id === 'lottie-symbol')?.name).toBe('box');
    expect(s.project.objects.map((o) => o.id)).toEqual(['box']);
    runTool(s, 'undo', {});
    expect(s.project.objects).toHaveLength(0);
    expect(s.project.assets).toHaveLength(0);
  });

  it('opens Lottie JSON as the document, and reports bad input', () => {
    const s: Session = { project: createProject() };
    const r = runTool(s, 'import_lottie', { json: LOTTIE, as: 'document' });
    expect(textOf(r)).toContain('Box anim');
    expect(s.project.meta.width).toBe(200);
    expect(runTool(s, 'import_lottie', {}).isError).toBe(true);
    expect(textOf(runTool(s, 'import_lottie', { json: { nope: 1 } }))).toMatch(/not a Lottie/);
    expect(textOf(runTool(s, 'import_lottie', { path: '/no/such/file.json' }))).toMatch(/cannot read/);
  });
});
