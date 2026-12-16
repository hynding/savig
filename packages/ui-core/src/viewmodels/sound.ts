// The Inspector's Sound section (roadmap 19, spec 2026-12-16-sound-sync): the selected audio
// clip's sync, repeat count, loop and volume, as a framework-neutral view-model and intents.
import { activeAudioClips, selectActiveSymbolAsset, type EditorState } from '@savig/editor-state';
import type { SoundSync } from '@savig/engine';

export const SOUND_SYNC_OPTIONS: { value: SoundSync; label: string; hint: string }[] = [
  { value: 'stream', label: 'Stream', hint: 'Follows the playhead; plays from the middle when you start there' },
  { value: 'event', label: 'Event', hint: 'Plays the whole sound from its start' },
  { value: 'start', label: 'Start', hint: 'Like Event, but not while the same sound is playing' },
  { value: 'stop', label: 'Stop', hint: 'Silences this sound where it is playing' },
];

export interface SoundVM {
  clipId: string;
  /** The sound's library name. */
  name: string;
  /** "Timeline" or the symbol's name, for sounds inside a symbol. */
  scope: string;
  sync: SoundSync;
  /** Plays back to back (1 = once). */
  repeat: number;
  loop: boolean;
  volume: number;
  /** Seconds the clip plays once. */
  length: number;
}

/** The selected clip in the active scope, or null when none is selected. */
export function soundViewModel(s: EditorState): SoundVM | null {
  const id = s.selectedAudioClipId;
  if (!id) return null;
  const clip = activeAudioClips(s).clips.find((c) => c.id === id);
  if (!clip) return null;
  const asset = s.history.present.assets.find((a) => a.id === clip.assetId);
  return {
    clipId: clip.id,
    name: asset?.name ?? 'Sound',
    scope: selectActiveSymbolAsset(s)?.name ?? 'Timeline',
    sync: clip.sync ?? 'stream',
    repeat: clip.repeat ?? 1,
    loop: clip.loop === true,
    volume: clip.volume,
    length: Math.max(0, clip.outPoint - clip.inPoint),
  };
}

export function soundIntents(s: () => EditorState) {
  return {
    setSync: (clipId: string, sync: SoundSync) => s().setAudioClipSound(clipId, { sync }),
    setRepeat: (clipId: string, repeat: number) => s().setAudioClipSound(clipId, { repeat }),
    setLoop: (clipId: string, loop: boolean) => s().setAudioClipSound(clipId, { loop }),
    setVolume: (clipId: string, volume: number) => s().setAudioClipSound(clipId, { volume }),
    remove: (clipId: string) => s().removeAudioClip(clipId),
    deselect: () => s().selectAudioClip(null),
  };
}
