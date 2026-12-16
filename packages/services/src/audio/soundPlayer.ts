// Sounds started by scripts and buttons (roadmap 19, spec 2026-12-16-sound-sync): one-shot
// playback outside the timeline's clips, for the editor preview. The exported runtime has its
// own copy (it bundles no services code).
import type { AudioBufferLike, AudioBufferSourceLike, AudioContextLike } from './audioEngine';

export interface SoundPlayer {
  play(assetId: string, volume: number): void;
  /** Stop one sound, or every sound this player started. */
  stop(assetId?: string): void;
}

export function createSoundPlayer(
  makeCtx: () => AudioContextLike,
  bytesOf: (assetId: string) => Uint8Array | undefined,
): SoundPlayer {
  let ctx: AudioContextLike | null = null;
  const buffers = new Map<string, Promise<AudioBufferLike | null>>();
  const playing = new Map<string, Set<AudioBufferSourceLike>>();
  const stopped = new Set<string>(); // stops that arrive while a sound is still decoding
  let generation = 0;

  const decode = (c: AudioContextLike, id: string): Promise<AudioBufferLike | null> => {
    let p = buffers.get(id);
    if (!p) {
      const bytes = bytesOf(id);
      p = bytes ? c.decodeAudioData(bytes.slice().buffer as ArrayBuffer).catch(() => null) : Promise.resolve(null);
      buffers.set(id, p);
    }
    return p;
  };

  return {
    play(assetId, volume) {
      try {
        ctx ??= makeCtx();
      } catch {
        return; // no Web Audio here: silent
      }
      const c = ctx;
      void c.resume?.();
      stopped.delete(assetId);
      const gen = generation;
      void decode(c, assetId).then((buffer) => {
        if (!buffer || gen !== generation || stopped.has(assetId)) return;
        const gain = c.createGain();
        gain.gain.value = volume;
        gain.connect(c.destination);
        const src = c.createBufferSource();
        src.buffer = buffer;
        src.connect(gain);
        src.start(c.currentTime, 0, buffer.duration);
        let set = playing.get(assetId);
        if (!set) playing.set(assetId, (set = new Set()));
        set.add(src);
      });
    },
    stop(assetId) {
      if (assetId === undefined) {
        generation++;
        for (const set of playing.values()) for (const s of set) s.stop();
        playing.clear();
        return;
      }
      stopped.add(assetId);
      for (const s of playing.get(assetId) ?? []) s.stop();
      playing.delete(assetId);
    },
  };
}
