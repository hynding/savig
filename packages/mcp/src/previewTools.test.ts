import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const image = (r: ToolResult) => r.content.find((c) => c.type === 'image') as { data: string; mimeType: string } | undefined;
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

function scenes(): Session {
  const s: Session = { project: createProject({ width: 100, height: 50, fps: 10 }) };
  run(s, 'load_dsl', {
    doc: {
      meta: { width: 100, height: 50, fps: 10 },
      scenes: [
        { name: 'Intro', duration: 1, objects: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10 }] },
        { name: 'Outro', duration: 1, objects: [{ type: 'ellipse', x: 0, y: 0, width: 10, height: 10 }] },
      ],
    },
  });
  return s;
}

describe('mcp/preview tools', () => {
  it('render_frame renders one scene by index or id, and a region', () => {
    const s = scenes();
    const r = run(s, 'render_frame', { scene: 1, time: 0.5 });
    expect(textOf(r)).toBe('Frame at 0.5s (scene "Outro")');
    expect(image(r)!.data).toMatch(/^iVBOR/);
    expect(textOf(run(s, 'render_frame', { scene: s.project.scenes![0].id }))).toContain('(scene "Intro")');
    expect(image(run(s, 'render_frame', { region: { x: 0, y: 0, width: 20, height: 20 } }))!.data).toMatch(/^iVBOR/);
    expect(() => run(s, 'render_frame', { scene: 9 })).toThrow(/no scene at index 9/);
  });

  it('render_contact_sheet returns one labeled grid', () => {
    const s = scenes();
    const r = run(s, 'render_contact_sheet', { count: 4, cellWidth: 80 });
    expect(textOf(r)).toBe('Contact sheet: 4 frames (2×2) at 0s, 0.6s, 1.3s, 1.9s');
    expect(image(r)!.mimeType).toBe('image/png');
    expect(() => run(s, 'render_contact_sheet', { scene: 'nope' })).toThrow(/no scene "nope"/);
    const bad = run(s, 'render_contact_sheet', { times: [] });
    expect(bad.isError).toBe(true);
  });

  it('render_gif can play just one scene', () => {
    const s = scenes();
    const r = run(s, 'render_gif', { scene: 0, fps: 5, width: 50 });
    expect(textOf(r)).toContain('(scene "Intro")');
    expect(image(r)!.mimeType).toBe('image/gif');
  });

  it('previews add no history', () => {
    const s = scenes();
    const before = s.history!.length;
    run(s, 'render_contact_sheet', { count: 2 });
    run(s, 'render_frame', { scene: 0 });
    expect(s.history).toHaveLength(before);
  });
});
