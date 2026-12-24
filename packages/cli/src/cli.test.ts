import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { loadSavig } from '@savig/services';
import { runCli, USAGE } from './cli';
import { writePsd } from '../../services/src/import/psd/psdFixture';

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
    expect(cli('describe', doc, '--outline').out).toMatch(/^- Scene "One"/);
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

  it('writes APNG, animated WebP and frame sequences (roadmap 17)', () => {
    const { dir, doc } = setup();
    const a = cli('apng', doc, '-o', join(dir, 'a.png'), '--fps', '4', '--width', '40');
    expect(a.code).toBe(0);
    expect(a.out).toMatch(/frames at 4 fps, 40×/);
    expect(isPng(join(dir, 'a.png'))).toBe(true);
    expect(cli('webp', doc, '-o', join(dir, 'a.webp'), '--fps', '2', '--width', '40', '--once').code).toBe(0);
    expect(readFileSync(join(dir, 'a.webp')).subarray(8, 12).toString()).toBe('WEBP');
    const f = cli('frames', doc, '-o', join(dir, 'seq'), '--fps', '2', '--width', '30', '--from', '1', '--to', '2');
    expect(f.code).toBe(0);
    expect(readdirSync(join(dir, 'seq'))).toHaveLength(2);
    expect(cli('frames', doc, '-o', join(dir, 'seq'), '--fps', '2', '--width', '30', '--from', '1', '--to', '2').code).toBe(2);
    expect(cli('frames', doc, '-o', join(dir, 'seq.zip'), '--format', 'svg', '--fps', '1').code).toBe(0);
    // Video (roadmap 20): the format comes from the name; alpha MP4 is refused.
    expect(cli('video', doc, '-o', join(dir, 'v.avi')).code).toBe(2);
    expect(cli('video', doc, '-o', join(dir, 'v.mp4'), '--transparent').err).toMatch(/MP4 has no transparency/);
    expect(cli('frames', doc, '-o', join(dir, 'x'), '--format', 'jpeg').code).toBe(2);
  });

  it('atlas packs library symbols into a zip, by name, and refuses unknown symbols', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-cli-'));
    const doc = join(dir, 'sym.json');
    writeFileSync(doc, JSON.stringify({
      meta: { name: 'Sprites', width: 200, height: 100, fps: 4 },
      symbols: [
        { id: 'spin', name: 'Spin', objects: [{ type: 'rect', id: 'r', x: 0, y: 0, width: 20, height: 10, animate: { rotation: [{ t: 0, value: 0 }, { t: 1, value: 90 }] } }] },
        { id: 'dot', name: 'Dot', objects: [{ type: 'ellipse', id: 'e', x: 0, y: 0, width: 10, height: 10 }] },
      ],
      scenes: [{ name: 'One', duration: 1, objects: [{ type: 'instance', id: 'i', symbol: 'spin' }] }],
    }));
    const r = cli('atlas', doc, '-o', join(dir, 'a.zip'), '--scale', '2', '--pot');
    expect(r.code, r.err).toBe(0);
    expect(r.out).toMatch(/2 symbols, 5 frames \(\d+ distinct\) in a \d+×\d+px atlas/);
    const files = unzipSync(new Uint8Array(readFileSync(join(dir, 'a.zip'))));
    const atlas = JSON.parse(new TextDecoder().decode(files['Sprites.json']));
    expect(Object.keys(atlas.animations)).toEqual(['Spin', 'Dot']);
    expect(atlas.meta.size.w & (atlas.meta.size.w - 1)).toBe(0);
    expect(cli('atlas', doc, '-o', join(dir, 'b.zip'), '--symbols', 'Dot').out).toMatch(/1 symbol, 1 frame \(/);
    expect(cli('atlas', doc, '-o', join(dir, 'c.zip'), '--symbols', 'Nope').err).toMatch(/no library symbol with id or name "Nope"/);
    expect(cli('atlas', doc).err).toMatch(/atlas needs -o <file>/);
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

  it('prints the versions for version and --version', () => {
    expect(cli('version').out).toBe('Savig 1.1.0 (file format 13.19.0)\n');
    expect(cli('--version').out).toBe('Savig 1.1.0 (file format 13.19.0)\n');
  });

  it('migrate upgrades an old .savig in place once, keeping the old file; --check reports', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-cli-migrate-'));
    const old = join(dir, 'Old.savig');
    const project = { meta: { name: 'Old', width: 100, height: 100, fps: 12, duration: 1, durationMode: 'manual', loop: false, version: 12 }, assets: [], objects: [], audioClips: [] };
    const original = zipSync({ 'project.json': strToU8(JSON.stringify(project)) });
    writeFileSync(old, original);

    expect(cli('describe', old).out).toMatch(/^Upgraded from file format 12.0.0 to 13.19.0/);
    const check = cli('migrate', old, '--check');
    expect(check.code).toBe(1);
    expect(check.out).toContain('format 12.0.0: older than 13.19.0');
    expect(readFileSync(old)).toEqual(Buffer.from(original)); // --check writes nothing

    const run = cli('migrate', old);
    expect(run.code).toBe(0);
    expect(run.out).toContain('Upgraded');
    expect(run.out).toContain(`Kept the old file as ${join(dir, 'Old.v12.savig')}`);
    expect(readFileSync(join(dir, 'Old.v12.savig'))).toEqual(Buffer.from(original));
    expect(loadSavig(new Uint8Array(readFileSync(old))).versionReport).toMatchObject({ fileFormat: '13.19.0', savedWith: '1.1.0', status: 'current' });

    expect(cli('migrate', old, '--check').code).toBe(0);
    const again = cli('migrate', old, '--json');
    expect(JSON.parse(again.out)).toMatchObject({ kind: 'savig', status: 'current', needsUpgrade: false });
    expect(again.out).not.toContain('"wrote"');
  });

  it('migrate writes a project .json to -o, leaves a newer minor alone in place, and refuses a newer major', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-cli-migrate-'));
    const meta = { name: 'P', width: 100, height: 100, fps: 12, duration: 1, durationMode: 'manual', loop: false };
    const pj = join(dir, 'p.json');
    writeFileSync(pj, JSON.stringify({ meta: { ...meta, version: 11 }, assets: [], objects: [], audioClips: [] }));
    expect(cli('migrate', pj, '-o', join(dir, 'out', 'p.json')).code).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, 'out', 'p.json'), 'utf8')).meta).toMatchObject({ version: 13, format: '13.19.0', savedWith: '1.1.0' });
    expect(existsSync(join(dir, 'p.v11.json'))).toBe(false); // -o never backs up

    const newer = join(dir, 'n.json');
    const newerText = JSON.stringify({ meta: { ...meta, version: 13, format: '13.20.0', savedWith: '1.3.0' }, assets: [], objects: [], audioClips: [] });
    writeFileSync(newer, newerText);
    const left = cli('migrate', newer);
    expect(left).toMatchObject({ code: 0 });
    expect(left.out).toContain('Not rewritten');
    expect(readFileSync(newer, 'utf8')).toBe(newerText);

    const future = join(dir, 'f.json');
    writeFileSync(future, JSON.stringify({ meta: { ...meta, version: 14, savedWith: '2.0.0', format: '14.0.0' }, assets: [], objects: [], audioClips: [] }));
    expect(cli('migrate', future)).toMatchObject({ code: 1, err: expect.stringContaining('saved by Savig 2.0.0') });
    expect(cli('migrate', join(dir, 'missing.savig')).code).toBe(1);
  });

  it('migrate refuses a ShortDoc', () => {
    const { doc } = setup();
    expect(cli('migrate', doc)).toMatchObject({ code: 1, err: expect.stringContaining('A ShortDoc has no file format') });
  });
  it('import converts a Lottie to a .savig, and every command reads a Lottie', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-cli-lottie-'));
    const json = join(dir, 'box.json');
    writeFileSync(json, JSON.stringify(LOTTIE));
    const r = cli('import', json);
    expect(r.code).toBe(0);
    const out = loadSavig(new Uint8Array(readFileSync(join(dir, 'box.savig')))).project;
    expect(out.meta).toMatchObject({ name: 'box', width: 200 });
    const dot = join(dir, 'box.lottie');
    writeFileSync(dot, zipSync({ 'manifest.json': strToU8('{"animations":[{"id":"a"}]}'), 'animations/a.json': strToU8(JSON.stringify(LOTTIE)) }));
    expect(cli('import', dot, '-o', join(dir, 'other')).code).toBe(0);
    expect(existsSync(join(dir, 'other.savig'))).toBe(true);
    expect(cli('describe', dot).out).toContain('box');
    expect(cli('render', json, '-o', join(dir, 'f.png')).code).toBe(0);
    expect(isPng(join(dir, 'f.png'))).toBe(true);
    expect(cli('import', join(dir, 'box.savig'))).toMatchObject({ code: 1 });
  });

  it('import converts an Animate .fla or XFL folder, and every command reads one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-cli-fla-'));
    const docXml = '<DOMDocument width="120" height="60" frameRate="12"><timelines><DOMTimeline name="S"><layers><DOMLayer name="Art"><frames><DOMFrame index="0">' +
      '<elements><DOMRectangleObject x="10" y="10" objectWidth="40" objectHeight="20"><fill><SolidColor color="#FF0000"/></fill></DOMRectangleObject>' +
      '<DOMVideoInstance/></elements></DOMFrame></frames></DOMLayer></layers></DOMTimeline></timelines></DOMDocument>';
    const fla = join(dir, 'Walk.fla');
    writeFileSync(fla, zipSync({ 'DOMDocument.xml': strToU8(docXml) }));
    const r = cli('import', fla);
    expect(r.code).toBe(0);
    expect(r.err).toContain('warning: VideoInstance elements were left out.');
    expect(loadSavig(new Uint8Array(readFileSync(join(dir, 'Walk.savig')))).project.meta).toMatchObject({ name: 'Walk', width: 120, fps: 12 });
    // An unpacked XFL folder, by folder or by its .xfl file.
    const folder = join(dir, 'Run');
    mkdirSync(folder);
    writeFileSync(join(folder, 'DOMDocument.xml'), docXml);
    writeFileSync(join(folder, 'Run.xfl'), 'PROXY-CS5');
    expect(cli('import', folder).code).toBe(0);
    expect(loadSavig(new Uint8Array(readFileSync(join(dir, 'Run.savig')))).project.meta.name).toBe('Run');
    expect(cli('import', join(folder, 'Run.xfl'), '-o', join(dir, 'again')).code).toBe(0);
    expect(existsSync(join(dir, 'again.savig'))).toBe(true);
    expect(cli('describe', fla).out).toContain('Walk');
    expect(cli('render', folder, '-o', join(dir, 'f.png')).code).toBe(0);
    expect(isPng(join(dir, 'f.png'))).toBe(true);
    const old = join(dir, 'Old.fla');
    writeFileSync(old, new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    expect(cli('import', old)).toMatchObject({ code: 1, err: expect.stringContaining('CS4 or earlier') });
  });

  it('import converts a Photoshop .psd, and every command reads one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-cli-psd-'));
    const psd = join(dir, 'Poster.psd');
    writeFileSync(psd, writePsd({
      width: 30,
      height: 20,
      layers: [
        { name: 'Back', rect: { left: 0, top: 0, right: 30, bottom: 20 }, rgba: new Uint8Array(30 * 20 * 4).fill(180) },
        { name: 'Levels', rect: { left: 0, top: 0, right: 30, bottom: 20 }, rgba: new Uint8Array(30 * 20 * 4).fill(180), keys: ['levl'] },
      ],
    }));
    const r = cli('import', psd);
    expect(r.code).toBe(0);
    expect(r.err).toContain('warning: Adjustment layers are left out.');
    const out = loadSavig(new Uint8Array(readFileSync(join(dir, 'Poster.savig')))).project;
    expect(out.meta).toMatchObject({ name: 'Poster', width: 30, height: 20 });
    expect(out.objects.map((o) => o.name)).toEqual(['Back']);
    expect(cli('describe', psd).out).toContain('Poster');
    expect(cli('render', psd, '-o', join(dir, 'f.png')).code).toBe(0);
    expect(isPng(join(dir, 'f.png'))).toBe(true);
    const bad = join(dir, 'Bad.psd');
    writeFileSync(bad, new Uint8Array([0x38, 0x42, 0x50, 0x53, 0, 9, ...new Array(30).fill(0)]));
    expect(cli('import', bad)).toMatchObject({ code: 1, err: expect.stringContaining('Unknown Photoshop file version 9') });
  });

  const hasFfmpeg = (() => {
    try {
      execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();
  it.skipIf(!hasFfmpeg)('import turns a video into a document with a reference layer and its sound (roadmap 19)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-cli-video-'));
    const clip = join(__dirname, '../../../e2e/fixtures/clip.webm'); // 1 s, 8 fps, 160x120, a tone
    const out = join(dir, 'Clip.savig');
    const r = cli('import', clip, '-o', out, '--fps', '24', '--every', '3', '--width', '80');
    expect(r).toMatchObject({ code: 0 });
    const { project, binaries } = loadSavig(new Uint8Array(readFileSync(out)));
    expect(project.meta).toMatchObject({ name: 'clip', width: 80, height: 60, fps: 24 });
    const layer = project.objects.find((o) => o.frames)!;
    expect(layer).toMatchObject({ guide: true, base: { x: 0, y: 0 } });
    expect(layer.frames!.keys).toHaveLength(8);
    expect(project.audioClips).toHaveLength(1);
    expect(Object.values(binaries)[0].length).toBeGreaterThan(1000);
    // --visible draws the pictures; --mute leaves the sound out; the default output sits beside it.
    const copy = join(dir, 'silent-copy.webm');
    writeFileSync(copy, readFileSync(clip));
    expect(cli('import', copy, '--visible', '--mute').code).toBe(0);
    const second = loadSavig(new Uint8Array(readFileSync(join(dir, 'silent-copy.savig')))).project;
    expect(second.objects.find((o) => o.frames)!.guide).toBeUndefined();
    expect(second.audioClips).toHaveLength(0);
    expect(cli('import', join(dir, 'missing.mp4'))).toMatchObject({ code: 1, err: expect.stringContaining('cannot read') });
  });
});
