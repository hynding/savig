import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const run = (s: Session, name: string, args: Record<string, unknown> = {}) => runTool(s, name, args);

describe('mcp Asset Warp tools (roadmap 18)', () => {
  it('pins a bar, keys a pin move, describes it and removes it', () => {
    const s: Session = { project: createProject({ duration: 1, durationMode: 'manual' }) };
    run(s, 'add_rect', { id: 'bar', x: 10, y: 10, width: 100, height: 20 });
    expect(textOf(run(s, 'add_warp_pin', { objectId: 'bar', x: 0, y: 10, id: 'base' }))).toContain('pin "base"');
    run(s, 'add_warp_pin', { objectId: 'bar', x: 100, y: 10, id: 'tip' });
    run(s, 'move_warp_pin', { objectId: 'bar', pinId: 'tip', x: 100, y: 10, time: 0 });
    expect(textOf(run(s, 'move_warp_pin', { objectId: 'bar', pinId: 'tip', x: 90, y: 60, time: 1 }))).toContain('keyed at 1s');
    expect(textOf(run(s, 'describe'))).toMatch(/warp pins=2 \[base, tip\] keyed: tip@\[0,1\]/);
    run(s, 'remove_warp_pin', { objectId: 'bar', pinId: 'base' });
    expect(() => run(s, 'move_warp_pin', { objectId: 'bar', pinId: 'base', x: 0, y: 0 })).toThrow(/no pin/);
    expect(() => run(s, 'add_warp_pin', { objectId: 'nope', x: 0, y: 0 })).toThrow(/one shape/);
  });
});

describe('mcp painted weights tools (roadmap 18)', () => {
  function rigged(): Session {
    const s: Session = { project: createProject() };
    run(s, 'add_rect', { id: 'bar', x: 0, y: 90, width: 200, height: 20 });
    run(s, 'add_bone', { id: 'b1', x: 0, y: 100, length: 100, angle: 0 });
    run(s, 'add_bone', { id: 'b2', parentId: 'b1', x: 100, y: 100, length: 100, angle: 0 });
    run(s, 'bind_skin', { objectId: 'bar', boneIds: ['b1', 'b2'] });
    return s;
  }
  it('lists, paints and replaces weights', () => {
    const s = rigged();
    const listed = textOf(run(s, 'get_skin_weights', { objectId: 'bar' }));
    expect(listed).toMatch(/^bones: b1, b2/);
    const out = textOf(run(s, 'paint_weights', { objectId: 'bar', boneId: 'b1', x: 200, y: 10, radius: 40, strength: 1 }));
    expect(out).toMatch(/Painted b1 weights on "bar": [1-9]\d* nodes? changed/);
    const rows = textOf(run(s, 'get_skin_weights', { objectId: 'bar' })).split('\n').slice(1);
    const n = rows.length;
    expect(() => run(s, 'set_skin_weights', { objectId: 'bar', weights: [[1, 0]] })).toThrow(new RegExp(`need ${n} rows`));
    run(s, 'set_skin_weights', { objectId: 'bar', weights: Array.from({ length: n }, () => [0.5, 0.5]) });
    expect(textOf(run(s, 'get_skin_weights', { objectId: 'bar' }))).toContain('0.5 0.5');
    expect(() => run(s, 'paint_weights', { objectId: 'bar', boneId: 'zz', x: 0, y: 0, radius: 5 })).toThrow(/not one of this skin's bones/);
  });
});
