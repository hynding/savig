import { describe, expect, it } from 'vitest';
import { expandAudioClips, soundAssetIds } from './soundSync';
import { clipTimelineEnd } from './soundClip';
import { computeProjectDuration } from './duration';
import { libraryUseCounts, unusedLibraryItems, libraryClosure } from './library';
import type { AudioClip, Project, SceneObject, SymbolAsset } from './types';

const meta = { name: 'p', width: 100, height: 100, fps: 10, duration: 10, durationMode: 'manual' as const, loop: false, version: 13 };
const clip = (id: string, startTime: number, extra: Partial<AudioClip> = {}): AudioClip => ({
  id, assetId: 'snd', startTime, inPoint: 0, outPoint: 2, volume: 1, ...extra,
});
const audioAsset = (id = 'snd') => ({ id, kind: 'audio' as const, name: id, mimeType: 'audio/wav', duration: 2 });
const project = (clips: AudioClip[], extra: Partial<Project> = {}): Project =>
  ({ meta, assets: [audioAsset()], objects: [], audioClips: clips, ...extra }) as unknown as Project;

const instance = (id: string, assetId: string, extra: Partial<SceneObject> = {}): SceneObject =>
  ({ id, assetId, zOrder: 0, anchorX: 0, anchorY: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {}, ...extra }) as unknown as SceneObject;
const symbol = (id: string, clips: AudioClip[], duration = 4, objects: SceneObject[] = []): SymbolAsset =>
  ({ id, kind: 'symbol', name: id, objects, width: 10, height: 10, duration, audioClips: clips }) as SymbolAsset;

describe('expandAudioClips', () => {
  it('returns the same array when nothing new is used (parity)', () => {
    const p = project([clip('a', 0), clip('b', 3)]);
    expect(expandAudioClips(p)).toBe(p.audioClips);
  });

  it('repeats play back to back, each with its fades', () => {
    const out = expandAudioClips(project([clip('a', 1, { repeat: 3, fadeIn: 0.5 })]));
    expect(out.map((c) => [c.id, c.startTime, c.fadeIn])).toEqual([['a', 1, 0.5], ['a#2', 3, 0.5], ['a#3', 5, 0.5]]);
    expect(out.every((c) => c.repeat === undefined)).toBe(true);
  });

  it('a loop repeats until the timeline ends', () => {
    const out = expandAudioClips(project([clip('a', 1, { loop: true })]), { end: 6 });
    expect(out.map((c) => c.startTime)).toEqual([1, 3, 5]);
  });

  it('event and start clips come out as event; stream as no sync', () => {
    const out = expandAudioClips(project([clip('a', 0, { sync: 'event' }), clip('b', 3, { sync: 'start' }), clip('c', 6, { sync: 'stream' })]));
    expect(out.map((c) => c.sync)).toEqual(['event', 'event', undefined]);
  });

  it('a start clip does not start while the same sound plays', () => {
    const out = expandAudioClips(project([clip('a', 0), clip('b', 1, { sync: 'start' }), clip('c', 2, { sync: 'start' })]));
    expect(out.map((c) => c.id)).toEqual(['a', 'c']);
  });

  it('a stop clip cuts the same sound short and plays nothing itself', () => {
    const p = project([clip('a', 0, { loop: true, fadeOut: 1 }), clip('s', 3, { sync: 'stop' }), { ...clip('o', 0), assetId: 'other' }]);
    const out = expandAudioClips(p, { end: 8 });
    expect(out.map((c) => [c.id, c.startTime, c.outPoint])).toEqual([
      ['a', 0, 2], ['o', 0, 2], ['a#2', 2, 1], ['a#3', 4, 2], ['a#4', 6, 2],
    ]);
    expect(out.find((c) => c.id === 'a#2')!.fadeOut).toBe(1);
  });

  it('a stop at the same time as a start lets the new sound play', () => {
    const out = expandAudioClips(project([clip('a', 0), clip('s', 1, { sync: 'stop' }), clip('b', 1)]));
    expect(out.map((c) => [c.id, c.outPoint])).toEqual([['a', 1], ['b', 2]]);
  });
});

describe('symbol sounds', () => {
  it('an instance plays its symbol sounds on its own clock', () => {
    const sym = symbol('sym', [clip('k', 0.5)]);
    const p = project([], { assets: [audioAsset(), sym], objects: [instance('i', 'sym')] });
    const out = expandAudioClips(p, { end: 3 });
    expect(out).toHaveLength(1);
    expect(out[0].startTime).toBeCloseTo(0.5);
    expect(out[0].id).toBe('i:k@0.5');
  });

  it('a looping instance replays them every loop, after its start offset', () => {
    const sym = symbol('sym', [clip('k', 0)], 2);
    const inst = instance('i', 'sym', { symbolTime: { startOffset: 1, loop: true, speed: 1 } });
    const p = project([], { assets: [audioAsset(), sym], objects: [inst] });
    const out = expandAudioClips(p, { end: 6 });
    expect(out.map((c) => Math.round(c.startTime * 100) / 100)).toEqual([1, 3, 5]);
  });

  it('nested instances compose their clocks; hidden ones are silent', () => {
    const inner = symbol('inner', [clip('k', 1)]);
    const outer = symbol('outer', [], 4, [instance('n', 'inner', { symbolTime: { startOffset: 1, loop: false, speed: 1 } })]);
    const p = project([], { assets: [audioAsset(), inner, outer], objects: [instance('i', 'outer'), instance('h', 'outer', { hidden: true })] });
    const out = expandAudioClips(p, { end: 5 });
    expect(out).toHaveLength(1);
    expect(out[0].startTime).toBeCloseTo(2);
    expect(out[0].id.startsWith('i/n:k@')).toBe(true);
  });

  it('a frozen instance is silent', () => {
    const sym = symbol('sym', [clip('k', 0.5)]);
    const p = project([], { assets: [audioAsset(), sym], objects: [instance('i', 'sym', { freezeFirstFrame: true })] });
    expect(expandAudioClips(p, { end: 3 })).toEqual([]);
  });

  it('symbol sounds count as uses and travel with the symbol', () => {
    const sym = symbol('sym', [clip('k', 0)]);
    const p = project([], { assets: [audioAsset(), sym], objects: [instance('i', 'sym')] });
    expect(libraryUseCounts(p).get('snd')).toBe(1);
    expect(unusedLibraryItems(p)).toEqual([]);
    expect(libraryClosure(p, ['sym'])).toEqual(['snd', 'sym']);
    expect(soundAssetIds(p)).toEqual(['snd']);
  });
});

describe('durations', () => {
  it('repeats extend the timeline; loops and stops do not', () => {
    expect(clipTimelineEnd(clip('a', 1, { repeat: 3 }))).toBe(7);
    expect(clipTimelineEnd(clip('a', 1, { loop: true }))).toBe(3);
    expect(clipTimelineEnd(clip('a', 1, { sync: 'stop' }))).toBe(1);
    const p = project([clip('a', 1, { repeat: 3 })], { meta: { ...meta, durationMode: 'auto' } } as Partial<Project>);
    expect(computeProjectDuration(p)).toBe(7);
  });
});

describe('button and script sounds (roadmap 19, 3/17)', () => {
  it('count as uses and ship with exports', () => {
    const sym = { ...symbol('btn', []), button: true, buttonSounds: { over: 'hover' } } as SymbolAsset;
    const obj = instance('i', 'btn', { behaviors: [{ id: 'b', event: 'click', actions: [{ kind: 'playSound', args: { assetId: 'snd' } }] }] });
    const p = project([], { assets: [audioAsset(), audioAsset('hover'), audioAsset('unused'), sym], objects: [obj] });
    expect(soundAssetIds(p).sort()).toEqual(['hover', 'snd']);
    expect(libraryUseCounts(p).get('hover')).toBe(1);
    expect(libraryUseCounts(p).get('snd')).toBe(1);
    expect(unusedLibraryItems(p)).toEqual(['unused']);
    expect(libraryClosure(p, ['btn'])).toEqual(['hover', 'btn']);
  });
});
