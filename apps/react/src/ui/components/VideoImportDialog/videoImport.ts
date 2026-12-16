// Video reference import (roadmap 18, 12/18): decode a video on the platform's ffmpeg (the desktop
// app's native one, else ffmpeg.wasm) into library pictures and, optionally, a WAV soundtrack.
import { extractVideoFrames, importAudio, importImage, MAX_AUDIO_BYTES, platformHost, type FfmpegSession } from '@savig/services';
import type { AudioAsset, ImageAsset } from '@savig/engine';
import { createFfmpegClient } from '../../export/ffmpegClient';

export interface VideoImportChoice {
  /** Keep every `hold`-th project frame: 1 = every frame, 2 = on twos… */
  hold: number;
  maxWidth: number;
  start: number;
  /** Seconds; absent = to the end (capped at VIDEO_MAX_FRAMES pictures). */
  duration?: number;
  sound: boolean;
}

export interface VideoImportResult {
  images: ImageAsset[];
  audio?: { asset: AudioAsset; bytes: Uint8Array };
  /** Set when the soundtrack was too long to keep. */
  soundSkipped?: string;
}

/** Seconds of a 16-bit PCM WAV, from its header. */
export function wavDuration(bytes: Uint8Array): number | undefined {
  if (bytes.length < 44) return undefined;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byteRate = v.getUint32(28, true);
  return byteRate > 0 ? (bytes.length - 44) / byteRate : undefined;
}

export async function importVideoFile(
  fileName: string,
  bytes: Uint8Array,
  fps: number,
  choice: VideoImportChoice,
  onProgress?: (p: number) => void,
  onSession?: (s: FfmpegSession) => void,
): Promise<VideoImportResult> {
  const session = (await platformHost().createFfmpeg?.()) ?? (await createFfmpegClient());
  onSession?.(session);
  const stem = fileName.replace(/\.[^.]+$/, '') || 'video';
  try {
    const res = await extractVideoFrames(session, fileName, bytes, {
      fps: fps / Math.max(1, choice.hold),
      maxWidth: choice.maxWidth,
      start: choice.start,
      ...(choice.duration !== undefined ? { duration: choice.duration } : {}),
      audio: choice.sound,
      stem,
      onProgress,
    });
    const images = res.frames.map((f) => ({ ...importImage(`${f.name}.jpg`, f.bytes), name: f.name }));
    if (!res.audio) return { images };
    if (res.audio.length > MAX_AUDIO_BYTES) return { images, soundSkipped: 'The sound is too long to import; import a shorter stretch to keep it.' };
    const { asset } = importAudio(`${stem} sound.wav`, res.audio, 'audio/wav');
    const duration = wavDuration(res.audio);
    return { images, audio: { asset: { ...asset, name: `${stem} sound`, ...(duration !== undefined ? { duration } : {}) }, bytes: res.audio } };
  } finally {
    session.terminate();
  }
}
