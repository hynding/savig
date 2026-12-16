import { describe, expect, it } from 'vitest';
import { copyMotionClip, createSceneObject } from '@savig/engine';
import { pastePropertiesOptions } from './pasteProperties';

describe('pastePropertiesOptions', () => {
  it('is empty with nothing copied', () => {
    expect(pastePropertiesOptions({ motionClipboard: null })).toEqual([]);
  });
  it('marks the parts the clip carries', () => {
    const o = createSceneObject('x', { tracks: { x: [{ time: 0, value: 0, easing: 'easeOut' }, { time: 1, value: 5, easing: 'linear' }] } });
    const rows = pastePropertiesOptions({ motionClipboard: copyMotionClip(o, 0) });
    expect(rows.filter((r) => r.available).map((r) => r.part)).toEqual(['position', 'eases']);
    expect(rows.map((r) => r.label)).toContain('Blend mode');
  });
});
