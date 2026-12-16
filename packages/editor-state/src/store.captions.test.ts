import { beforeEach, describe, expect, it } from 'vitest';
import { store } from './store';

const SRT = '1\n00:00:00,500 --> 00:00:01,500\nHello there\n\n2\n00:00:02,000 --> 00:00:03,000\nBye\n';

beforeEach(() => store.getState().newProject());

describe('captions (roadmap 19)', () => {
  it('imports a track as one undo step and removes it again', () => {
    const id = store.getState().importCaptions(SRT, { label: 'English', lang: 'en' });
    expect(id).toBeTruthy();
    const tracks = store.getState().history.present.captions!;
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({ label: 'English', lang: 'en' });
    expect(tracks[0].cues.map((c) => c.text)).toEqual(['Hello there', 'Bye']);
    store.getState().undo();
    expect(store.getState().history.present.captions).toBeUndefined();
    store.getState().redo();
    store.getState().removeCaptionTrack(id!);
    expect('captions' in store.getState().history.present).toBe(false);
  });

  it('names unnamed tracks, sets one default and toasts on a bad file', () => {
    const a = store.getState().importCaptions(SRT)!;
    const b = store.getState().importCaptions(SRT)!;
    expect(store.getState().history.present.captions!.map((t) => t.label)).toEqual(['Captions 1', 'Captions 2']);
    store.getState().setDefaultCaptionTrack(b);
    store.getState().setDefaultCaptionTrack(a);
    const tracks = store.getState().history.present.captions!;
    expect(tracks.find((t) => t.id === a)!.default).toBe(true);
    expect('default' in tracks.find((t) => t.id === b)!).toBe(false);
    const before = store.getState().history.present;
    expect(store.getState().importCaptions('not captions at all')).toBeNull();
    expect(store.getState().history.present).toBe(before);
  });

  it('toggles the Stage caption overlay preference', () => {
    const shown = store.getState().showCaptions;
    store.getState().toggleCaptions();
    expect(store.getState().showCaptions).toBe(!shown);
    store.getState().toggleCaptions();
  });
});
