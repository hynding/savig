import { describe, expect, it } from 'vitest';
import { applyEasing, createProject } from '@savig/engine';
import { compileShort, decompileProject, type ShortDoc } from './dsl';
import { describeProject } from './describe';
import { convertToFrames, deleteEase, listEases, resolveEasing, saveEase } from './timelineAgents';
import { addRect, setKeyframe } from './build';

const curve = { type: 'cubicBezier', p1: 0.2, p2: 0.9, p3: 0.4, p4: 1 } as const;

describe('timeline agents (roadmap 18)', () => {
  it('convertToFrames swaps a tween for a frames layer', () => {
    let p = createProject({ fps: 10, duration: 1, durationMode: 'manual' });
    p = addRect(p, { id: 'r', x: 0, y: 0, width: 10, height: 10 }).project;
    p = setKeyframe(p, { objectId: 'r', property: 'x', time: 0, value: 0 });
    p = setKeyframe(p, { objectId: 'r', property: 'x', time: 1, value: 50 });
    const r = convertToFrames(p, 'r', { every: 1 });
    expect(r.keyCount).toBe(11);
    expect(r.project.objects.find((o) => o.id === r.layerId)!.frames!.keys).toHaveLength(11);
    expect(() => convertToFrames(p, 'zz')).toThrow('no object with id "zz"');
    expect(describeProject(r.project)).toContain(r.layerId);
  });

  it('resolveEasing reads names, saved eases and curves; rejects the rest', () => {
    const p = saveEase(createProject(), 'Snappy', curve, { id: 'e1' });
    expect(resolveEasing(p, 'easeIn')).toBe('easeIn');
    expect(resolveEasing(p, 'snappy')).toEqual(curve);
    expect(resolveEasing(p, 'quad_in')).toMatchObject({ type: 'cubicBezier', p1: 0.11 });
    expect(resolveEasing(p, curve)).toEqual(curve);
    expect(resolveEasing(p, undefined)).toBeUndefined();
    expect(() => resolveEasing(p, 'zig')).toThrow(/unknown easing "zig".*Snappy/);
    expect(() => resolveEasing(p, { type: 'cubicBezier', p1: 5, p2: 0, p3: 0, p4: 0 })).toThrow(/cubicBezier/);
  });

  it('saveEase copies a preset by name; deleteEase by name; listEases', () => {
    let p = saveEase(createProject(), 'Mine', 'backOut', { id: 'b' });
    expect(p.eases![0].easing).toEqual({ type: 'cubicBezier', p1: 0.34, p2: 1.5, p3: 0.64, p4: 1 });
    expect(() => saveEase(p, 'Lin', 'linear')).toThrow(/cubic-bezier/);
    expect(listEases(p).saved.map((e) => e.name)).toEqual(['Mine']);
    expect(listEases(p).presets).toContain('Expo In Out');
    p = deleteEase(p, 'MINE');
    expect(p.eases).toBeUndefined();
  });

  it('the DSL takes doc eases and preset names, and round-trips them', () => {
    const doc: ShortDoc = {
      meta: { fps: 10 },
      eases: [{ name: 'Snappy', easing: curve }],
      objects: [
        {
          type: 'rect', id: 'r', x: 0, y: 0, width: 10, height: 10,
          animate: { x: [{ t: 0, value: 0 }, { t: 1, value: 10, easing: 'Snappy' }], y: [{ t: 0, value: 0 }, { t: 1, value: 10, easing: 'expoOut' }] },
        },
      ],
    };
    const p = compileShort(doc);
    const r = p.objects.find((o) => o.id === 'r')!;
    expect(r.tracks.x![1].easing).toEqual(curve);
    expect(applyEasing(r.tracks.y![1].easing, 0.5)).toBeGreaterThan(0.9);
    expect(p.eases).toEqual([{ id: expect.any(String), name: 'Snappy', easing: curve }]);
    const back = decompileProject(p);
    expect(back.eases).toEqual([{ name: 'Snappy', easing: curve }]);
    expect(() => compileShort({ ...doc, objects: [{ type: 'rect', x: 0, y: 0, width: 1, height: 1, animate: { x: [{ t: 0, value: 0, easing: 'nope' }] } }] })).toThrow('unknown easing "nope"');
  });

  it('describe reports a translucent group and saved eases', () => {
    const p = compileShort({
      eases: [{ name: 'Snappy', easing: curve }],
      objects: [{ type: 'group', id: 'g', base: { opacity: 0.5 }, children: [{ type: 'rect', id: 'a', x: 0, y: 0, width: 5, height: 5 }] }],
    });
    const text = describeProject(p);
    expect(text).toContain('layer opacity=0.5');
    expect(text).toContain('Saved eases: "Snappy" cubic-bezier(0.2, 0.9, 0.4, 1)');
  });
});
