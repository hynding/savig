import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { encodePng } from '@savig/core/node';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

// 20×20: left half red, right half blue.
const px = new Uint8Array(20 * 20 * 4);
for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) px.set(x < 10 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * 20 + x) * 4);
const HALVES = `data:image/png;base64,${Buffer.from(encodePng(20, 20, px)).toString('base64')}`;

function withPicture(): Session {
  const s: Session = { project: createProject({ width: 200, height: 200 }) };
  run(s, 'add_image', { id: 'pic', dataUrl: HALVES, x: 0, y: 0 });
  return s;
}

describe('mcp painting tools (roadmap 18)', () => {
  it('brush_path paints with a named brush', () => {
    const s: Session = { project: createProject() };
    const pts = Array.from({ length: 20 }, (_, i) => ({ x: i * 5, y: 10 + (i % 3) }));
    expect(textOf(run(s, 'brush_path', { points: pts, brush: 'Soft brush', id: 'stroke' }))).toMatch(/Painted brush stroke "stroke" \(filled outline\)/);
    expect(() => run(s, 'brush_path', { points: pts, brush: 'Crayon' })).toThrow(/no brush/);
  });

  it('set_bitmap_fill fills and clears a shape', () => {
    const s = withPicture();
    run(s, 'add_rect', { id: 'r', x: 0, y: 0, width: 50, height: 50 });
    const imageId = s.project.objects.find((o) => o.id === 'pic')!.assetId;
    expect(textOf(run(s, 'set_bitmap_fill', { id: 'r', imageId, scale: 2 }))).toContain('filled with picture');
    expect(textOf(run(s, 'describe'))).toContain(`fill=picture ${imageId}`);
    run(s, 'set_bitmap_fill', { id: 'r', imageId: null });
    expect(textOf(run(s, 'describe'))).not.toContain('fill=picture');
  });

  it('magic_wand cuts the clicked half out', () => {
    const s = withPicture();
    const out = textOf(run(s, 'magic_wand', { id: 'pic', x: 3, y: 3, newId: 'cut' }));
    expect(out).toMatch(/Cut out "cut" from "pic": 200 px² around #ff0000/);
    const ids = s.project.objects.map((o) => o.id);
    expect(ids.indexOf('cut')).toBe(ids.indexOf('pic') + 1);
    expect(() => run(s, 'magic_wand', { id: 'pic', x: 50, y: 3 })).toThrow(/outside the 20×20 picture/);
    expect(() => run(s, 'magic_wand', { id: 'cut', x: 1, y: 1 })).toThrow(/not an imported picture/);
  });
});
