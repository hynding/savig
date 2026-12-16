import { describe, expect, it } from 'vitest';
import { createProject, createSymbolAsset, expandAudioClips } from '@savig/engine';
import type { Project, SymbolAsset } from '@savig/engine';
import { addAudioClip } from './build';
import { addSymbolSound, removeSymbolSound, setButtonSound, setClipSound } from './sound';
import { compileShort, decompileProject } from './dsl';
import { describeProject } from './describe';
import { validateProject } from './validate';

const base = (): Project => ({
  ...createProject({ name: 'Sound' }),
  assets: [{ id: 'snd', kind: 'audio', name: 'beep.wav', mimeType: 'audio/wav', duration: 1 }, createSymbolAsset({ id: 'S', name: 'Bird', objects: [] })],
});
const sym = (p: Project) => p.assets.find((a) => a.id === 'S') as SymbolAsset;
const codes = (p: Project) => validateProject(p).map((i) => i.code);

describe('sound builders (roadmap 19)', () => {
  it('addAudioClip takes sync/repeat/loop and setClipSound edits or clears them', () => {
    let { project: p } = addAudioClip(base(), { assetId: 'snd', at: 0, inPoint: 0, outPoint: 1, id: 'c', sync: 'event', repeat: 3 });
    expect(p.audioClips[0]).toMatchObject({ sync: 'event', repeat: 3 });
    p = setClipSound(p, 'c', { sync: 'stream', repeat: 1, loop: true });
    expect(p.audioClips[0]).toMatchObject({ loop: true });
    expect('sync' in p.audioClips[0] || 'repeat' in p.audioClips[0]).toBe(false);
    expect(() => setClipSound(p, 'nope', { sync: 'event' })).toThrow(/no audio clip/);
  });

  it('symbol sounds: add (outPoint from the asset), edit through setClipSound, remove', () => {
    const added = addSymbolSound(base(), 'S', { assetId: 'snd', at: 0.5, sync: 'start' });
    const id = added.id;
    let p = added.project;
    expect(sym(p).audioClips).toEqual([{ id, assetId: 'snd', startTime: 0.5, inPoint: 0, outPoint: 1, volume: 1, sync: 'start' }]);
    p = setClipSound(p, id, { repeat: 2 });
    expect(sym(p).audioClips![0].repeat).toBe(2);
    p = removeSymbolSound(p, 'S', id);
    expect('audioClips' in sym(p)).toBe(false);
  });

  it('button sounds set and clear; validate flags a non-audio sound', () => {
    let p = setButtonSound(base(), 'S', 'over', 'snd');
    expect(sym(p).buttonSounds).toEqual({ over: 'snd' });
    expect(codes(p)).not.toContain('dangling-button-sound');
    expect(codes(setButtonSound(p, 'S', 'down', 'S'))).toContain('dangling-button-sound');
    p = setButtonSound(p, 'S', 'over', null);
    expect('buttonSounds' in sym(p)).toBe(false);
  });

  it('validate checks repeat, sync and unmatched stops, also inside symbols', () => {
    let { project: p } = addAudioClip(base(), { assetId: 'snd', at: 0, inPoint: 0, outPoint: 1, id: 'c', sync: 'stop' });
    expect(codes(p)).toContain('audio-stop-unmatched');
    ({ project: p } = addSymbolSound(p, 'S', { assetId: 'snd', id: 'k' }));
    expect(codes(p)).not.toContain('audio-stop-unmatched');
    p = setClipSound(p, 'k', { repeat: 2.5 });
    expect(codes(p)).toContain('audio-repeat');
  });

  it('the DSL round-trips clip sync and symbol / button sounds', () => {
    const doc = {
      meta: { name: 'Rt' },
      objects: [],
      symbols: [{ id: 'S', name: 'Bird', button: true, buttonSounds: { down: 'snd' }, sounds: [{ id: 'k', asset: 'snd', at: 0.25, in: 0, out: 1, sync: 'event' as const }], objects: [] }],
      audio: { clips: [{ id: 'c', asset: 'snd', at: 0, in: 0, out: 1, repeat: 2, loop: true as const }] },
    };
    const p = compileShort(doc);
    expect(sym(p)).toMatchObject({ buttonSounds: { down: 'snd' }, audioClips: [{ id: 'k', sync: 'event', startTime: 0.25 }] });
    expect(p.audioClips[0]).toMatchObject({ repeat: 2, loop: true });
    const back = decompileProject(p);
    expect(back.symbols![0]).toMatchObject({ buttonSounds: { down: 'snd' }, sounds: [{ id: 'k', sync: 'event' }] });
    expect(back.audio!.clips![0]).toMatchObject({ repeat: 2, loop: true });
  });

  it('describe lists sync, symbol sounds and button sounds', () => {
    let { project: p } = addAudioClip(base(), { assetId: 'snd', at: 0, inPoint: 0, outPoint: 1, id: 'c', sync: 'event', repeat: 2 });
    ({ project: p } = addSymbolSound(p, 'S', { assetId: 'snd', at: 1 }));
    p = setButtonSound(p, 'S', 'over', 'snd');
    const text = describeProject(p);
    expect(text).toContain('"c" event ×2');
    expect(text).toContain('Symbol sounds "Bird": beep.wav @1s');
    expect(text).toContain('Button sounds "Bird": over beep.wav');
    expect(expandAudioClips(p).map((c) => c.id)).toEqual(['c', 'c#2']);
  });
});
