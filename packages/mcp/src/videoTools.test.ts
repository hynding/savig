import { execFileSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { loadSavig } from '@savig/services';
import { runTool, type Session, type ToolResult } from './tools';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const CLIP = path.resolve(__dirname, '../../../e2e/fixtures/clip.webm'); // 1 s, 8 fps, 160x120, a tone
const SILENT = path.resolve(__dirname, '../../../e2e/fixtures/silent.webm'); // 0.5 s, 8 fps, no sound
const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasFfmpeg)('mcp import_video (roadmap 18)', () => {
  it('imports a reference layer with its sound, saves the sound and undoes in one step', () => {
    const s: Session = { project: createProject({ fps: 24 }) };
    const out = textOf(runTool(s, 'import_video', { path: CLIP, every: 3, maxWidth: 80, id: 'ref' }));
    expect(out).toMatch(/Imported 8 video picture\(s\) as frame layer "ref" as a reference \(guide\) layer with [\d.]+s of sound/);
    const layer = s.project.objects.find((o) => o.id === 'ref')!;
    expect(layer.guide).toBe(true);
    expect(layer.frames!.keys).toHaveLength(8);
    expect(layer.frames!.keys[1].time).toBeCloseTo(3 / 24);
    const pic = s.project.assets.find((a) => a.id === 'ref-f0-asset');
    expect(pic).toMatchObject({ kind: 'image', mimeType: 'image/jpeg', width: 80, height: 60 });
    expect(s.project.audioClips).toEqual([expect.objectContaining({ assetId: 'ref-audio', startTime: 0 })]);
    expect(s.binaries?.['ref-audio']?.length).toBeGreaterThan(1000);

    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'savig-mcp-')), 'v.savig');
    runTool(s, 'save_file', { path: file });
    expect(loadSavig(new Uint8Array(readFileSync(file))).binaries['ref-audio']).toBeDefined();

    runTool(s, 'undo', {});
    expect(s.project.objects).toHaveLength(0);
    expect(s.project.audioClips).toHaveLength(0);
  });

  it('imports a stretch as a plain layer and says when there is no sound', () => {
    const s: Session = { project: createProject({ fps: 8 }) };
    expect(textOf(runTool(s, 'import_video', { path: CLIP, from: 0.5, length: 0.25, guide: false, sound: false, id: 'v' }))).toMatch(/Imported 2 video picture\(s\) as frame layer "v"\./);
    expect(s.project.objects.find((o) => o.id === 'v')!.guide).toBeUndefined();
    expect(textOf(runTool(s, 'import_video', { path: SILENT, id: 'q' }))).toContain('(the clip has no sound)');
  });

  it('reports unreadable files', () => {
    const s: Session = { project: createProject() };
    expect(textOf(runTool(s, 'import_video', { path: '/nope/x.mp4' }))).toMatch(/could not read/);
    expect(textOf(runTool(s, 'import_video', { path: path.resolve(__dirname, 'tools.ts') }))).toMatch(/import_video: ffmpeg could not read/);
  });
});
