import { describe, it, expect } from 'vitest';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset } from '@savig/engine';
import { saveSavig } from '@savig/services';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);
const RED = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';

function session(): Session {
  const s: Session = { project: createProject({ width: 100, height: 100 }) };
  run(s, 'add_image', { dataUrl: RED, x: 0, y: 0, id: 'pic', name: 'Red' });
  // A bitmap only the library holds (imported, never placed).
  s.project = { ...s.project, assets: [...s.project.assets, { id: 'blue', kind: 'image', name: 'Blue', mimeType: 'image/png', dataUrl: RED, width: 2, height: 2 }] };
  return s;
}

describe('mcp library tools (roadmap 17)', () => {
  it('list_library and delete_unused_items (dry run first)', () => {
    const s = session();
    const list = textOf(run(s, 'list_library'));
    expect(list).toContain('pic-asset "Red" image uses=1');
    expect(list).toMatch(/"Blue" image uses=0 UNUSED/);
    expect(textOf(run(s, 'delete_unused_items', { dryRun: true }))).toMatch(/^Would delete 1: .*"Blue"/);
    expect(textOf(run(s, 'delete_unused_items'))).toContain('Deleted 1 unused item(s)');
    expect(textOf(run(s, 'list_library'))).not.toContain('Blue');
    expect(textOf(run(s, 'delete_unused_items'))).toBe('Every library item is in use.');
  });

  it('new_symbol, duplicate_symbol, set_bitmap, swap_bitmap', () => {
    const s = session();
    expect(textOf(run(s, 'new_symbol', { name: 'Hero', id: 'H' }))).toContain('New empty symbol "Hero" (H)');
    expect(textOf(run(s, 'duplicate_symbol', { symbolId: 'H' }))).toContain('as "Hero copy"');
    expect(textOf(run(s, 'set_bitmap', { imageId: 'pic-asset', smoothing: false }))).toContain('smoothing off');
    expect(textOf(run(s, 'list_library', { kind: 'image' }))).toContain('sharp');
    expect(run(s, 'set_bitmap', { imageId: 'pic-asset' }).isError).toBe(true);
    const blue = 'blue';
    expect(textOf(run(s, 'swap_bitmap', { ids: ['pic'], imageId: blue }))).toContain('Swapped pic');
    expect(s.project.objects.find((o) => o.id === 'pic')!.assetId).toBe(blue);
  });

  it('import_library_items lists another file, then imports with sounds', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'savig-lib-')));
    const src = {
      ...createProject(),
      assets: [
        createVectorAsset('rect', { id: 'sh' }),
        createSymbolAsset({ id: 'Tree', name: 'Tree', objects: [createSceneObject('sh', { id: 'leaf' })] }),
        { id: 'beep', kind: 'audio', name: 'Beep', mimeType: 'audio/wav' } as never,
      ],
    };
    writeFileSync(join(dir, 'kit.savig'), saveSavig({ project: src, binaries: { beep: new Uint8Array([9, 9]) } }));
    const s = session();
    expect(textOf(run(s, 'import_library_items', { path: join(dir, 'kit.savig') }))).toBe('beep "Beep" audio\nTree "Tree" symbol');
    expect(textOf(run(s, 'import_library_items', { path: join(dir, 'kit.savig'), ids: ['Tree', 'beep'] }))).toContain('Imported Tree as Tree, beep as beep (3 asset(s) copied, 0 reused)');
    expect(Array.from(s.binaries!.beep)).toEqual([9, 9]);
    expect(textOf(run(s, 'import_library_items', { path: join(dir, 'kit.savig'), ids: ['Tree'] }))).toContain('Already in this library');
    expect(run(s, 'import_library_items', { path: join(dir, 'missing.savig') }).isError).toBe(true);
  });
});
