import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '@savig/editor-state';
import { soundIntents, soundViewModel } from './sound';
import { timelineViewModel } from './timeline';

beforeEach(() => {
  store.getState().newProject();
  const p = store.getState().history.present;
  store.getState().setProject({
    ...p,
    assets: [{ id: 'a1', kind: 'audio', name: 'beep.wav', mimeType: 'audio/wav', duration: 2 }],
    audioClips: [{ id: 'c1', assetId: 'a1', startTime: 0, inPoint: 0, outPoint: 2, volume: 0.5, repeat: 3 }],
  });
});

describe('soundViewModel', () => {
  it('is null until a clip is selected, then describes it', () => {
    expect(soundViewModel(store.getState())).toBeNull();
    store.getState().selectAudioClip('c1');
    expect(soundViewModel(store.getState())).toEqual({
      clipId: 'c1', name: 'beep.wav', scope: 'Timeline', sync: 'stream', repeat: 3, loop: false, volume: 0.5, length: 2,
    });
  });

  it('intents edit the clip and the timeline badges follow', () => {
    store.getState().selectAudioClip('c1');
    const i = soundIntents(store.getState);
    i.setSync('c1', 'event');
    i.setLoop('c1', true);
    const clip = timelineViewModel(store.getState()).audioClips[0];
    expect(clip).toMatchObject({ sync: 'event', plays: 0, selected: true });
    i.remove('c1');
    expect(soundViewModel(store.getState())).toBeNull();
  });
});
