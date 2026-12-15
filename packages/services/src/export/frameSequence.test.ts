// Frame-sequence export plan + zip (roadmap 17, spec 2026-12-15-frame-sequence-export).
import { describe, expect, it } from 'vitest';
import { unzipSync, strToU8 } from 'fflate';
import { createKeyframe, createProject, createSceneObject } from '@savig/engine';
import { frameFileName, planFrameSequence, zipFrameSequence } from './frameSequence';

function project(seconds = 1) {
  const p = createProject({ width: 200, height: 100, fps: 24 });
  p.meta.name = 'My Film';
  p.objects.push(createSceneObject('a', { id: 'o', tracks: { x: [createKeyframe(0, 0), createKeyframe(seconds, 10)] } }));
  return p;
}

describe('planFrameSequence', () => {
  it('names frames with padded numbers and samples i / fps', () => {
    const plan = planFrameSequence(project(), { format: 'png', fps: 10, width: 100 });
    expect(plan).toMatchObject({ fps: 10, width: 100, height: 50, totalFrames: 10, stem: 'My-Film' });
    expect(plan.frames[0]).toEqual({ number: 1, time: 0, name: 'My-Film_0001.png' });
    expect(plan.frames[9]).toEqual({ number: 10, time: 0.9, name: 'My-Film_0010.png' });
    expect(frameFileName('x', 7, 12345, 'jpeg')).toBe('x_00007.jpg');
  });

  it('a range picks frames; SVG keeps the artboard size; bad ranges and too many frames throw', () => {
    const plan = planFrameSequence(project(), { format: 'svg', fps: 10, width: 999, from: 3, to: 5 });
    expect(plan.frames.map((f) => f.name)).toEqual(['My-Film_0003.svg', 'My-Film_0004.svg', 'My-Film_0005.svg']);
    expect(plan.frames[0].time).toBeCloseTo(0.2);
    expect(plan).toMatchObject({ width: 200, height: 100 });
    expect(planFrameSequence(project(), { format: 'png', fps: 500, width: 1 })).toMatchObject({ fps: 120, width: 16 });
    expect(() => planFrameSequence(project(), { format: 'png', fps: 10, width: 100, from: 8, to: 3 })).toThrow(/No frames/);
    expect(() => planFrameSequence(project(100), { format: 'png', fps: 60, width: 100 })).toThrow(/at most 3600/);
    expect(() => planFrameSequence(project(), { format: 'gif' as never, fps: 10, width: 100 })).toThrow(/Unknown frame format/);
  });
});

describe('zipFrameSequence', () => {
  it('puts the frames in a folder named after the stem', () => {
    const zip = zipFrameSequence('S', [{ name: 'S_0001.svg', bytes: strToU8('<svg/>') }, { name: 'S_0002.svg', bytes: strToU8('<svg></svg>') }], 'svg');
    const files = unzipSync(zip);
    expect(Object.keys(files)).toEqual(['S/S_0001.svg', 'S/S_0002.svg']);
    expect(new TextDecoder().decode(files['S/S_0002.svg'])).toBe('<svg></svg>');
  });
});
