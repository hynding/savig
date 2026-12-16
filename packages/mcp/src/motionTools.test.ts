import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createVectorAsset } from '@savig/engine';
import { runTool, type Session } from './tools';

const session = (): Session => {
  const a = createSceneObject('x', {
    id: 'a',
    tracks: { rotation: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 90, easing: 'easeOut' }] },
    blendMode: 'multiply',
  });
  const b = createSceneObject('x', { id: 'b' });
  const v = createVectorAsset('rect', { id: 'x' });
  return { project: { ...createProject(), assets: [v], objects: [a, b] } };
};

describe('paste_motion (roadmap 19)', () => {
  it('copies one object\'s motion onto others from a start time', () => {
    const s = session();
    runTool(s, 'paste_motion', { fromId: 'a', toIds: ['b'], start: 2 });
    const b = s.project.objects.find((o) => o.id === 'b')!;
    expect(b.tracks.rotation!.map((k) => [k.time, k.value])).toEqual([[2, 0], [3, 90]]);
    expect(b.blendMode).toBe('multiply');
  });

  it('pastes only the chosen parts and rejects unknown objects', () => {
    const s = session();
    runTool(s, 'paste_motion', { fromId: 'a', toIds: ['b'], parts: ['blend'] });
    const b = s.project.objects.find((o) => o.id === 'b')!;
    expect(b.tracks.rotation).toBeUndefined();
    expect(b.blendMode).toBe('multiply');
    expect(() => runTool(s, 'paste_motion', { fromId: 'a', toIds: ['nope'] })).toThrow(/no object/);
  });
});

describe('set_accessibility (roadmap 19)', () => {
  it('names a button and clears it again', () => {
    const s = session();
    runTool(s, 'set_accessibility', { ids: ['a'], name: 'Spin it', tabIndex: 1 });
    expect(s.project.objects[0].a11y).toEqual({ name: 'Spin it', tabIndex: 1 });
    runTool(s, 'set_accessibility', { ids: ['a'], name: null, tabIndex: null });
    expect(s.project.objects[0].a11y).toBeUndefined();
    runTool(s, 'set_publish_settings', { description: 'A spinning box', reducedMotion: 'pause' });
    expect(s.project.publish?.html).toEqual({ description: 'A spinning box', reducedMotion: 'pause' });
  });
});

describe('add_captions / remove_captions (roadmap 19)', () => {
  it('adds a track from text and removes it', () => {
    const s = session();
    runTool(s, 'add_captions', { text: 'WEBVTT\n\n00:00.000 --> 00:01.000\nHi', label: 'English', lang: 'en' });
    expect(s.project.captions![0]).toMatchObject({ label: 'English', lang: 'en', cues: [{ start: 0, end: 1, text: 'Hi' }] });
    expect(runTool(s, 'add_captions', {}).isError).toBe(true);
    runTool(s, 'remove_captions', {});
    expect(s.project.captions).toBeUndefined();
  });
});
