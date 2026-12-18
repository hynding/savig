import { describe, it, expect, beforeEach } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';
import { sandboxFromArgs } from './sandbox';
import { findFfmpeg } from '@savig/core/node';
import { execFileSync } from 'node:child_process';

const ffmpeg = findFfmpeg();
const hasProres = !!ffmpeg && execFileSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' }).includes(' prores_ks ');

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const image = (r: ToolResult) => r.content.find((c) => c.type === 'image') as { data: string; mimeType: string } | undefined;
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

let dir: string;
function session(): Session {
  const s: Session = { project: createProject({ width: 100, height: 50, fps: 4 }) };
  const loaded = run(s, 'load_dsl', {
    doc: { meta: { name: 'Demo', width: 100, height: 50, fps: 4, duration: 1, durationMode: 'manual' }, objects: [{ type: 'rect', id: 'r', x: 0, y: 0, width: 10, height: 10, animate: { x: [{ t: 0, value: 0 }, { t: 1, value: 80 }] } }] },
  });
  if (loaded.isError) throw new Error(textOf(loaded));
  return s;
}
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'savig-export-')));
});

describe('mcp export tools (roadmap 17)', () => {
  it('render_video refuses alpha MP4 (roadmap 20)', () => {
    const r = run(session(), 'render_video', { path: join(dir, 'v.mp4'), format: 'mp4', transparent: true });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('MP4 has no transparency');
  });

  it.skipIf(!hasProres)('render_video writes a transparent ProRes MOV (roadmap 20)', () => {
    const r = run(session(), 'render_video', { path: join(dir, 'v.mov'), format: 'mov', transparent: true, width: 40 });
    expect(textOf(r)).toMatch(/MOV \(prores_ks, with alpha\): 4 frames at 4 fps, 40×20px/);
    expect(readFileSync(join(dir, 'v.mov')).subarray(4, 8).toString()).toMatch(/ftyp|wide|mdat/);
  });

  it('render_apng / render_webp return the image and save it with path', () => {
    const s = session();
    const a = run(s, 'render_apng', { fps: 4 });
    expect(a.isError).toBeFalsy();
    expect(textOf(a)).toMatch(/^APNG: 4 frames at 4 fps, 360×180px/);
    expect(image(a)!.mimeType).toBe('image/png');
    const w = run(s, 'render_webp', { fps: 2, width: 40, loop: false, path: join(dir, 'out.webp') });
    expect(textOf(w)).toContain('saved to');
    expect(readFileSync(join(dir, 'out.webp')).subarray(8, 12).toString()).toBe('WEBP');
    expect(image(w)!.mimeType).toBe('image/webp');
  });

  it('render_texture_atlas saves the zip with path', () => {
    const s = session();
    expect(run(s, 'create_symbol', { objectIds: ['r'], name: 'Mover' }).isError).toBeFalsy();
    const r = run(s, 'render_texture_atlas', { symbols: ['Mover'], path: join(dir, 'atlas.zip') });
    expect(r.isError, textOf(r)).toBeFalsy();
    expect(textOf(r)).toContain('saved to');
    expect(Object.keys(unzipSync(new Uint8Array(readFileSync(join(dir, 'atlas.zip'))))).sort()).toEqual(['Demo.json', 'Demo.png']);
  });

  it('render_frames writes a new folder or a zip, never over existing frames', () => {
    const s = session();
    const r = run(s, 'render_frames', { path: join(dir, 'frames'), width: 20 });
    expect(textOf(r)).toMatch(/Saved 4 PNG frames \(Demo_0001\.png … Demo_0004\.png\)/);
    expect(readdirSync(join(dir, 'frames'))).toEqual(['Demo_0001.png', 'Demo_0002.png', 'Demo_0003.png', 'Demo_0004.png']);
    expect(textOf(run(s, 'render_frames', { path: join(dir, 'frames'), width: 20 }))).toContain('already exists');
    run(s, 'render_frames', { path: join(dir, 'f.zip'), format: 'svg', from: 2, to: 2 });
    expect(Object.keys(unzipSync(readFileSync(join(dir, 'f.zip'))))).toEqual(['Demo/Demo_0002.svg']);
  });

  it('set_publish_settings + export_html write the settings into the bundle', () => {
    const s = session();
    expect(textOf(run(s, 'set_publish_settings', { scale: 'fill', autoplay: false, separateFiles: true }))).toContain('"scale":"fill"');
    expect(run(s, 'set_publish_settings', { scale: 'zoom' }).isError).toBe(true);
    expect(textOf(run(s, 'describe'))).toContain('Publish (HTML): scale fill');
    run(s, 'export_html', { path: join(dir, 'page') });
    const zip = unzipSync(readFileSync(join(dir, 'page.zip')));
    expect(Object.keys(zip)).toEqual(expect.arrayContaining(['index.html', 'savig-runtime.js', 'savig-project.json']));
    expect(strFromU8(zip['index.html'])).toContain('autoplay: false');
    expect(textOf(run(s, 'set_publish_settings', { scale: null, autoplay: null, separateFiles: null }))).toContain('cleared');
  });

  it('the folder sandbox applies', () => {
    mkdirSync(join(dir, 'ok'));
    const s = { ...session(), sandbox: sandboxFromArgs(['--write-root', join(dir, 'ok')], dir) };
    expect(run(s, 'render_frames', { path: join(dir, 'outside') }).isError).toBe(true);
    expect(run(s, 'export_html', { path: join(dir, 'outside.zip') }).isError).toBe(true);
    expect(run(s, 'render_apng', { path: join(dir, 'outside.png') }).isError).toBe(true);
  });
});
