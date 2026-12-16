import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

function tweened(): Session {
  const s: Session = { project: createProject({ width: 200, height: 200, fps: 10, duration: 1, durationMode: 'manual' }) };
  run(s, 'add_rect', { id: 'r', x: 0, y: 0, width: 10, height: 10 });
  run(s, 'set_keyframe', { objectId: 'r', property: 'x', time: 0, value: 0 });
  run(s, 'set_keyframe', { objectId: 'r', property: 'x', time: 1, value: 100, easing: 'Cubic Out' });
  return s;
}

describe('mcp timeline tools (roadmap 18)', () => {
  it('set_keyframe takes a preset ease name', () => {
    const s = tweened();
    const k = s.project.objects.find((o) => o.id === 'r')!.tracks.x![1];
    expect(k.easing).toEqual({ type: 'cubicBezier', p1: 0.33, p2: 1, p3: 0.68, p4: 1 });
    expect(() => run(s, 'set_keyframe', { objectId: 'r', property: 'x', time: 0.5, value: 3, easing: 'wobbly' })).toThrow('unknown easing "wobbly"');
  });

  it('convert_to_frames replaces the tween with a frames layer', () => {
    const s = tweened();
    const out = textOf(run(s, 'convert_to_frames', { objectId: 'r', every: 2 }));
    expect(out).toMatch(/Converted "r" to frames layer \S+ \(6 keys\)/);
    expect(s.project.objects.some((o) => o.id === 'r')).toBe(false);
    expect(s.project.objects.filter((o) => o.frames)).toHaveLength(1);
    const still = run(s, 'add_rect', { id: 'still', x: 0, y: 0, width: 5, height: 5 });
    expect(still.isError).toBeFalsy();
    expect(() => run(s, 'convert_to_frames', { objectId: 'still' })).toThrow("isn't animated");
  });

  it('save_ease, list_eases, use by name, delete_ease', () => {
    const s = tweened();
    run(s, 'save_ease', { name: 'Snappy', easing: { type: 'cubicBezier', p1: 0.2, p2: 0.9, p3: 0.4, p4: 1 } });
    run(s, 'save_ease', { name: 'Bounce', easing: 'backOut' });
    const list = textOf(run(s, 'list_eases'));
    expect(list).toContain('"Snappy" cubic-bezier(0.2, 0.9, 0.4, 1)');
    expect(list).toContain('"Bounce" cubic-bezier(0.34, 1.5, 0.64, 1)');
    expect(list).toContain('Presets: linear, easeIn, easeOut, easeInOut, Sine In');
    run(s, 'set_keyframe', { objectId: 'r', property: 'y', time: 1, value: 50, easing: 'snappy' });
    expect(s.project.objects.find((o) => o.id === 'r')!.tracks.y![0].easing).toMatchObject({ p1: 0.2, p2: 0.9 });
    expect(textOf(run(s, 'describe'))).toContain('Saved eases: "Snappy" cubic-bezier(0.2, 0.9, 0.4, 1); "Bounce"');
    run(s, 'delete_ease', { ease: 'Snappy' });
    expect(s.project.eases!.map((e) => e.name)).toEqual(['Bounce']);
    expect(() => run(s, 'delete_ease', { ease: 'nope' })).toThrow('no saved ease');
  });
});
