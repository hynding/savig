import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '@savig/engine';
import { saveSavig } from '@savig/services';
import { checkRead, checkWrite, isWithin, realPathOf, sandboxFromArgs, type FileSandbox } from './sandbox';
import { runTool, type Session, type ToolResult } from './tools';
import { dispatchTool } from './editorLink';
import { createSavigMcpServer } from './server';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');

let base: string;
let work: string;
let assets: string;
let outside: string;
let sandbox: FileSandbox;

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'savig-sandbox-')));
  work = join(base, 'work');
  assets = join(base, 'assets');
  outside = join(base, 'outside');
  for (const d of [work, assets, outside]) mkdirSync(d);
  writeFileSync(join(outside, 'secret.csv'), 'a,b\n1,2\n');
  writeFileSync(join(outside, 'doc.savig'), saveSavig({ project: createProject(), binaries: {} }));
  writeFileSync(join(work, 'doc.savig'), saveSavig({ project: createProject(), binaries: {} }));
  writeFileSync(join(assets, 'table.csv'), 'year,units\n2020,4\n');
  // Links inside the roots that point out of them.
  symlinkSync(join(outside, 'secret.csv'), join(work, 'link.csv'));
  symlinkSync(outside, join(work, 'escape'));
  sandbox = sandboxFromArgs(['--read-root', assets, '--write-root', work], base);
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('sandbox paths', () => {
  it('reads roots from the command line, defaulting to the working folder', () => {
    expect(sandboxFromArgs([], work)).toEqual({ readRoots: [work], writeRoots: [work] });
    expect(sandbox).toEqual({ readRoots: [assets, work], writeRoots: [work] });
    expect(sandboxFromArgs([`--read-root=${assets}`], base)).toEqual({ readRoots: [assets], writeRoots: [] });
    expect(() => sandboxFromArgs(['--write-root', join(base, 'nope')], base)).toThrow(/no such folder/);
    expect(() => sandboxFromArgs(['--read-root'], base)).toThrow(/needs a folder/);
  });

  it('resolves links, including those of a file not yet created', () => {
    expect(realPathOf(join(work, 'escape', 'new', 'x.savig'))).toBe(join(outside, 'new', 'x.savig'));
    expect(isWithin(work, join(work, '..notes'))).toBe(true); // a file named "..notes" is inside
    expect(isWithin(work, `${work}2`)).toBe(false);
    expect(isWithin(work, work)).toBe(true);
  });

  it('checks reads and writes', () => {
    expect(checkRead(sandbox, join(assets, 'table.csv'), 't')).toBe(join(assets, 'table.csv'));
    expect(checkRead(sandbox, join(work, 'doc.savig'), 't')).toBe(join(work, 'doc.savig'));
    expect(() => checkRead(sandbox, join(work, 'link.csv'), 't')).toThrow(/outside the folders this server may read/);
    expect(() => checkRead(sandbox, join(work, '..', 'outside', 'secret.csv'), 't')).toThrow(/--read-root/);
    expect(() => checkWrite(sandbox, join(assets, 'x.savig'), 't')).toThrow(/may write .*--write-root/);
    expect(() => checkWrite(sandbox, join(work, 'escape', 'x.savig'), 't')).toThrow(/may write/);
    expect(checkWrite(sandbox, join(work, 'new', 'x.savig'), 't')).toBe(join(work, 'new', 'x.savig'));
    expect(checkRead(undefined, 'rel.csv', 't')).toBe(join(process.cwd(), 'rel.csv'));
  });
});

describe('file tools in a sandbox', () => {
  const session = (): Session => ({ project: createProject(), sandbox });

  it('open_file and save_file stay inside their roots', () => {
    const s = session();
    expect(textOf(runTool(s, 'open_file', { path: join(outside, 'doc.savig') }))).toMatch(/open_file: .* outside the folders this server may read/);
    expect(runTool(s, 'open_file', { path: join(work, 'doc.savig') }).isError).toBeFalsy();
    expect(textOf(runTool(s, 'save_file', { path: join(assets, 'copy') }))).toMatch(/save_file: .*may write/);
    expect(textOf(runTool(s, 'save_file', { path: join(work, 'escape', 'copy') }))).toMatch(/may write/);
    expect(textOf(runTool(s, 'save_file', { path: join(work, 'out', 'copy') }))).toMatch(/^Saved \d+ bytes/);
  });

  it('imports read from read roots only, and a link out is refused', () => {
    const s = session();
    expect(runTool(s, 'add_data_table', { path: join(assets, 'table.csv'), id: 't' }).isError).toBeFalsy();
    expect(textOf(runTool(s, 'add_data_table', { path: join(work, 'link.csv') }))).toMatch(/outside the folders/);
    expect(textOf(runTool(s, 'add_image', { path: join(outside, 'secret.csv'), x: 0, y: 0 }))).toMatch(/add_image: .*outside/);
    expect(textOf(runTool(s, 'import_lottie', { path: join(outside, 'secret.csv') }))).toMatch(/import_lottie: .*outside/);
    expect(textOf(runTool(s, 'import_image_sequence', { folder: join(work, 'escape') }))).toMatch(/import_image_sequence: .*outside/);
    expect(textOf(runTool(s, 'import_image_sequence', { paths: [join(outside, 'secret.csv')] }))).toMatch(/outside/);
  });

  it('migrate_file needs a read root to check and a write root to rewrite', () => {
    const s = session();
    expect(textOf(runTool(s, 'migrate_file', { path: join(outside, 'doc.savig'), check: true }))).toMatch(/may read/);
    expect(runTool(s, 'migrate_file', { path: join(work, 'doc.savig'), check: true }).isError).toBeFalsy();
    writeFileSync(join(assets, 'old.savig'), saveSavig({ project: createProject(), binaries: {} }));
    expect(textOf(runTool(s, 'migrate_file', { path: join(assets, 'old.savig') }))).toMatch(/may write/);
    expect(textOf(runTool(s, 'migrate_file', { path: join(assets, 'old.savig'), output: join(work, 'up.savig') }))).not.toMatch(/outside/);
  });

  it('connect_editor reads an agent-named bridge file only inside the roots', async () => {
    const r = await dispatchTool(session(), 'connect_editor', { bridgeFile: join(outside, 'secret.csv') });
    expect(textOf(r)).toMatch(/connect_editor: .*outside the folders/);
  });

  it('the stdio server always has a sandbox (the working folder by default)', () => {
    const { session: s } = createSavigMcpServer();
    expect(s.sandbox?.writeRoots).toEqual([realpathSync(process.cwd())]);
    expect(createSavigMcpServer({ sandbox }).session.sandbox).toBe(sandbox);
  });
});
