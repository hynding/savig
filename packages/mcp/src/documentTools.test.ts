import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { loadSavig } from '@savig/services';
import { strToU8, zipSync } from 'fflate';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HISTORY_LIMIT, runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const fresh = (): Session => ({ project: createProject() });
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

function withShapes(): Session {
  const s = fresh();
  run(s, 'add_rect', { id: 'body', x: 0, y: 0, width: 40, height: 40, fill: '#f00' });
  run(s, 'add_ellipse', { id: 'eye', x: 5, y: 5, width: 6, height: 6 });
  return s;
}

describe('mcp/document tools', () => {
  it('save_file then open_file round-trips a project, keeping binaries and the path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-'));
    const s = withShapes();
    s.binaries = { aud: new Uint8Array([1, 2, 3]) };
    const r = run(s, 'save_file', { path: join(dir, 'nested', 'hero') });
    const path = join(dir, 'nested', 'hero.savig');
    expect(textOf(r)).toContain(path);
    expect(existsSync(path)).toBe(true);
    expect(s.filePath).toBe(path);
    expect(loadSavig(new Uint8Array(readFileSync(path))).binaries.aud).toEqual(new Uint8Array([1, 2, 3]));

    const t = fresh();
    run(t, 'open_file', { path });
    expect(t.project.objects.map((o) => o.id)).toEqual(['body', 'eye']);
    expect(t.filePath).toBe(path);
    expect(t.binaries?.aud).toEqual(new Uint8Array([1, 2, 3]));
    // save_file with no path writes back to the opened file
    run(t, 'update_object', { objectId: 'body', name: 'Torso' });
    run(t, 'save_file');
    expect(loadSavig(new Uint8Array(readFileSync(path))).project.objects.find((o) => o.id === 'body')!.name).toBe('Torso');
  });

  it('open_file reports unreadable and non-savig files without touching the session', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-'));
    const s = withShapes();
    const before = s.project;
    const missing = run(s, 'open_file', { path: join(dir, 'nope.savig') });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toMatch(/cannot read/);
    writeFileSync(join(dir, 'junk.savig'), 'not a zip');
    const junk = run(s, 'open_file', { path: join(dir, 'junk.savig') });
    expect(junk.isError).toBe(true);
    expect(textOf(junk)).toMatch(/not a readable \.savig/);
    expect(s.project).toBe(before);
    expect(s.history).toHaveLength(2); // only the two adds
  });

  it('open_file upgrades an older file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-'));
    const old = createProject();
    // saveSavig stamps the current format, so zip an old project.json by hand.
    writeFileSync(join(dir, 'old.savig'), zipSync({ 'project.json': strToU8(JSON.stringify({ ...old, meta: { ...old.meta, version: 9 } })) }));
    const s = fresh();
    const r = run(s, 'open_file', { path: join(dir, 'old.savig') });
    expect(s.project.meta.version).toBe(13);
    expect(textOf(r)).toContain('Upgraded from file format 9.0.0 to 13.16.0');
  });

  it('migrate_file checks, upgrades in place with a backup, and leaves the session alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-'));
    const old = createProject();
    const path = join(dir, 'old.savig');
    writeFileSync(path, zipSync({ 'project.json': strToU8(JSON.stringify({ ...old, meta: { ...old.meta, version: 12 } })) }));
    const s = withShapes();
    const before = s.project;
    expect(textOf(run(s, 'migrate_file', { path, check: true }))).toContain('format 12.0.0: older than 13.16.0');
    const r = run(s, 'migrate_file', { path });
    expect(textOf(r)).toContain(`Kept the old file as ${join(dir, 'old.v12.savig')}`);
    expect(loadSavig(new Uint8Array(readFileSync(path))).versionReport?.status).toBe('current');
    expect(s.project).toBe(before);
    const future = join(dir, 'future.json');
    writeFileSync(future, JSON.stringify({ ...old, meta: { ...old.meta, version: 20 } }));
    expect(run(s, 'migrate_file', { path: future }).isError).toBe(true);
  });

  it('save_file needs a path for a project that never had one', () => {
    const r = run(fresh(), 'save_file');
    expect(r.isError).toBe(true);
    expect(textOf(r)).toMatch(/give a path/);
  });

  it('new_short forgets the file binding', () => {
    const s = withShapes();
    s.filePath = '/tmp/x.savig';
    s.binaries = {};
    run(s, 'new_short', {});
    expect(s.filePath).toBeUndefined();
    expect(s.binaries).toBeUndefined();
  });

  it('find_objects filters by name and kind', () => {
    const s = withShapes();
    run(s, 'add_text', { id: 'label', x: 0, y: 50, content: 'Hi' });
    expect(textOf(run(s, 'find_objects', { name: 'ey' }))).toMatch(/^eye ".*" \(vector\) z=1$/);
    expect(textOf(run(s, 'find_objects', { kind: 'text' }))).toContain('label');
    expect(textOf(run(s, 'find_objects', { name: 'zzz' }))).toBe('No matching objects.');
  });

  it('find_objects and edits target the current scene', () => {
    const s = withShapes();
    run(s, 'add_scene', { name: 'Two' });
    run(s, 'add_rect', { id: 'sky', x: 0, y: 0, width: 10, height: 10 });
    expect(textOf(run(s, 'find_objects'))).toBe(textOf(run(s, 'find_objects', { name: 'sky' })));
    run(s, 'update_object', { objectId: 'sky', y: 99 });
    const scene = s.project.scenes!.find((sc) => sc.id === s.currentSceneId)!;
    expect(scene.objects.find((o) => o.id === 'sky')!.base.y).toBe(99);
  });

  it('update_object warns when keyframes shadow a base value', () => {
    const s = withShapes();
    run(s, 'set_keyframe', { objectId: 'body', property: 'x', time: 0, value: 0 });
    const r = run(s, 'update_object', { objectId: 'body', x: 30, hidden: true });
    expect(textOf(r)).toMatch(/x has keyframes/);
    expect(s.project.objects.find((o) => o.id === 'body')!.hidden).toBe(true);
  });

  it('set_style recolors a shape', () => {
    const s = withShapes();
    run(s, 'set_style', { objectId: 'body', fill: '#0f0', stroke: '#000', strokeWidth: 2 });
    const a = s.project.assets.find((x) => x.id === 'body-asset')!;
    expect(a.kind === 'vector' && a.style).toMatchObject({ fill: '#0f0', stroke: '#000', strokeWidth: 2 });
  });

  it('duplicate_objects, arrange and delete_objects', () => {
    const s = withShapes();
    const r = run(s, 'duplicate_objects', { ids: ['body'], offset: 5 });
    const copy = s.project.objects.at(-1)!;
    expect(textOf(r)).toContain(`body → ${copy.id}`);
    expect(copy.base.x).toBe(5);
    run(s, 'arrange', { objectId: copy.id, op: 'back' });
    expect(s.project.objects.find((o) => o.id === copy.id)!.zOrder).toBe(0);
    run(s, 'delete_objects', { ids: [copy.id] });
    expect(s.project.objects.map((o) => o.id)).toEqual(['body', 'eye']);
    expect(s.project.assets.some((a) => a.id === copy.assetId)).toBe(false);
    expect(() => run(s, 'delete_objects', { ids: ['ghost'] })).toThrow(/No object "ghost"/);
  });

  it('undo and redo walk named steps; a new edit clears redo', () => {
    const s = withShapes();
    run(s, 'update_object', { objectId: 'body', name: 'Torso' });
    run(s, 'set_style', { objectId: 'eye', fill: '#00f' });
    expect(textOf(run(s, 'history'))).toBe(
      'Undo (oldest first):\n1. add_rect body\n2. add_ellipse eye\n3. update_object body\n4. set_style eye',
    );
    const u = run(s, 'undo', { steps: 2 });
    expect(textOf(u)).toContain('Undid: set_style eye; update_object body.');
    expect(s.project.objects.find((o) => o.id === 'body')!.name).not.toBe('Torso');
    expect(textOf(run(s, 'history'))).toContain('Redo (next first):\n1. update_object body\n2. set_style eye');
    run(s, 'redo');
    expect(s.project.objects.find((o) => o.id === 'body')!.name).toBe('Torso');
    run(s, 'delete_objects', { ids: ['eye'] });
    expect(s.future).toEqual([]);
    expect(run(s, 'redo').isError).toBe(true);
  });

  it('read-only tools and failed edits add no history', () => {
    const s = withShapes();
    run(s, 'describe');
    run(s, 'find_objects');
    run(s, 'arrange', { objectId: 'body', op: 'sideways' });
    expect(() => run(s, 'set_style', { objectId: 'nope', fill: '#000' })).toThrow();
    expect(s.history).toHaveLength(2);
    expect(run(fresh(), 'undo').isError).toBe(true);
  });

  it('undoing open_file restores the previous document and its path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-'));
    const other = withShapes();
    run(other, 'save_file', { path: join(dir, 'other.savig') });
    const s = fresh();
    run(s, 'add_rect', { id: 'mine', x: 0, y: 0, width: 5, height: 5 });
    run(s, 'save_file', { path: join(dir, 'mine.savig') });
    run(s, 'open_file', { path: join(dir, 'other.savig') });
    expect(s.filePath).toBe(join(dir, 'other.savig'));
    run(s, 'undo');
    expect(s.project.objects.map((o) => o.id)).toEqual(['mine']);
    expect(s.filePath).toBe(join(dir, 'mine.savig'));
  });

  it('save_file adds no history, and undoing an edit keeps the save path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-'));
    const s = withShapes();
    run(s, 'save_file', { path: join(dir, 'a.savig') });
    expect(s.history!.map((e) => e.label)).toEqual(['add_rect body', 'add_ellipse eye']);
    run(s, 'update_object', { objectId: 'body', x: 3 });
    run(s, 'undo', { steps: 3 });
    expect(s.filePath).toBe(join(dir, 'a.savig'));
    run(s, 'redo', { steps: 3 });
    expect(s.project.objects.find((o) => o.id === 'body')!.base.x).toBe(3);
    expect(s.filePath).toBe(join(dir, 'a.savig'));
  });

  it('redo of open_file binds the opened file again', () => {
    const dir = mkdtempSync(join(tmpdir(), 'savig-mcp-'));
    const other = withShapes();
    run(other, 'save_file', { path: join(dir, 'b.savig') });
    const s = fresh();
    run(s, 'open_file', { path: join(dir, 'b.savig') });
    run(s, 'undo');
    expect(s.filePath).toBeUndefined();
    run(s, 'redo');
    expect(s.filePath).toBe(join(dir, 'b.savig'));
    expect(s.project.objects).toHaveLength(2);
  });

  it('history keeps at most HISTORY_LIMIT steps', () => {
    const s = fresh();
    run(s, 'add_rect', { id: 'r', x: 0, y: 0, width: 5, height: 5 });
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) run(s, 'update_object', { objectId: 'r', x: i });
    expect(s.history).toHaveLength(HISTORY_LIMIT);
  });

  it('runTool reports unknown tools', () => {
    expect(run(fresh(), 'nope').isError).toBe(true);
  });
});
