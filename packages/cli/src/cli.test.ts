import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { loadSavig } from '@savig/services';
import { runCli, USAGE } from './cli';

function cli(...argv: string[]) {
  let out = '';
  let err = '';
  const code = runCli(argv, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

const DOC = {
  meta: { name: 'Demo', width: 200, height: 100, fps: 12 },
  scenes: [
    { name: 'One', duration: 1, objects: [{ type: 'ellipse', id: 'ball', x: 10, y: 40, width: 20, height: 20, animate: { x: [{ t: 0, value: 10 }, { t: 1, value: 170 }] } }] },
    { name: 'Two', duration: 1, objects: [{ type: 'rect', id: 'box', x: 50, y: 20, width: 40, height: 40 }] },
  ],
};

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'savig-cli-'));
  const doc = join(dir, 'doc.json');
  writeFileSync(doc, JSON.stringify(DOC));
  return { dir, doc };
}

const isPng = (p: string) => [...readFileSync(p).subarray(0, 4)].join() === '137,80,78,71';

describe('savig CLI (roadmap 15 slice 5)', () => {
  it('prints usage for help, no command, and -h', () => {
    expect(cli().out).toBe(USAGE);
    expect(cli('help').code).toBe(0);
    expect(cli('-h').out).toBe(USAGE);
  });

  it('usage errors exit 2', () => {
    const { doc } = setup();
    expect(cli('describe').code).toBe(2);
    expect(cli('frobnicate', doc).err).toMatch(/unknown command "frobnicate"/);
    expect(cli('render', doc).err).toMatch(/render needs -o <file>/);
    expect(cli('render', doc, '-o', '/tmp/x.png', '--time', 'soon').err).toMatch(/--time must be a number/);
    expect(cli('render', doc, '-o', '/tmp/x.png', '--region', '1,2,3').err).toMatch(/--region must be x,y,width,height/);
    expect(cli('render', doc, '-o', '/tmp/x.png', '--scene', '7').err).toMatch(/no scene at index 7/);
    expect(cli('describe', doc, '--bogus').code).toBe(2);
    expect(cli('export', doc, '-o', '/tmp/x').err).toMatch(/export needs --format html\|svg/);
  });

  it('describe and dsl read a ShortDoc', () => {
    const { dir, doc } = setup();
    expect(cli('describe', doc).out).toContain('Short "Demo"');
    const back = JSON.parse(cli('dsl', doc).out);
    expect(back.scenes.map((s: { name: string }) => s.name)).toEqual(['One', 'Two']);
    expect(cli('dsl', doc, '-o', join(dir, 'out', 'back.json')).code).toBe(0);
    expect(existsSync(join(dir, 'out', 'back.json'))).toBe(true);
  });

  it('validate reports schema and model problems, with --json, and exits 1 on errors', () => {
    const { dir, doc } = setup();
    const ok = cli('validate', doc);
    expect([ok.code, ok.out]).toEqual([0, `0 errors, 0 warnings in ${doc}\n`]);
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ objects: [{ type: 'rect', x: 0, y: 0, width: 5, height: 5, fill: 'red' }] }));
    const r = cli('validate', bad);
    expect(r.code).toBe(1);
    expect(r.out).toContain('[error] schema: objects[0]: unknown field "fill"; it goes inside "style" (style.fill)');
    const j = JSON.parse(cli('validate', bad, '--json').out);
    expect(j).toMatchObject({ kind: 'shortdoc', errors: 1, warnings: 0 });
    // other commands refuse a doc that fails the schema
    expect(cli('describe', bad)).toMatchObject({ code: 1 });
    expect(cli('describe', bad).err).toMatch(/doesn't match the ShortDoc schema/);
  });

  it('reads .savig and project .json files, and reports unreadable input', () => {
    const { dir, doc } = setup();
    const savig = join(dir, 'demo.savig');
    expect(cli('export', doc, '--format', 'savig', '-o', join(dir, 'demo')).code).toBe(0);
    expect(loadSavig(new Uint8Array(readFileSync(savig))).project.scenes).toHaveLength(2);
    expect(cli('describe', savig).out).toContain('Short "Demo"');
    const projectJson = join(dir, 'project.json');
    writeFileSync(projectJson, JSON.stringify(loadSavig(new Uint8Array(readFileSync(savig))).project));
    expect(cli('validate', projectJson, '--json').out).toContain('"kind": "project-json"');
    expect(cli('describe', join(dir, 'missing.savig')).err).toMatch(/cannot read/);
    writeFileSync(join(dir, 'junk.json'), 'nope');
    expect(cli('describe', join(dir, 'junk.json'))).toMatchObject({ code: 1 });
  });

  it('renders a frame, a scene, a region, a contact sheet and a GIF', () => {
    const { dir, doc } = setup();
    expect(cli('render', doc, '-o', join(dir, 'f.png'), '--time', '0.5', '--width', '100').code).toBe(0);
    expect(isPng(join(dir, 'f.png'))).toBe(true);
    expect(cli('render', doc, '-o', join(dir, 's.png'), '--scene', '1', '--region', '40,10,60,60').code).toBe(0);
    const sheet = cli('sheet', doc, '-o', join(dir, 'sheet.png'), '--count', '4', '--cell-width', '80');
    expect(sheet.out).toContain('4 frames at 0s, 0.667s, 1.25s, 1.917s');
    expect(isPng(join(dir, 'sheet.png'))).toBe(true);
    expect(cli('sheet', doc, '-o', join(dir, 'x.png'), '--times', '0,a').code).toBe(2);
    expect(cli('gif', doc, '-o', join(dir, 'a.gif'), '--fps', '4', '--width', '60', '--scene', 'Two').code).toBe(2);
    expect(cli('gif', doc, '-o', join(dir, 'a.gif'), '--fps', '4', '--width', '60').code).toBe(0);
    expect(readFileSync(join(dir, 'a.gif')).subarray(0, 3).toString()).toBe('GIF');
  });

  it('exports every format', () => {
    const { dir, doc } = setup();
    const outs: Record<string, string> = { html: 'b.zip', svg: 'a.svg', 'css-svg': 'c.svg', 'static-svg': 's.svg', lottie: 'l.json', 'sprite-sheet': 'sp.zip' };
    for (const [format, name] of Object.entries(outs)) {
      const r = cli('export', doc, '--format', format, '-o', join(dir, name));
      expect(r.code, format).toBe(0);
    }
    expect(Object.keys(unzipSync(new Uint8Array(readFileSync(join(dir, 'b.zip'))))).sort()).toEqual(['index.html', 'savig-runtime.js']);
    expect(readFileSync(join(dir, 'a.svg'), 'utf8')).toMatch(/^<svg/);
    expect(JSON.parse(readFileSync(join(dir, 'l.json'), 'utf8')).fr).toBe(12);
    expect(Object.keys(unzipSync(new Uint8Array(readFileSync(join(dir, 'sp.zip'))))).length).toBe(2);
  });
});
