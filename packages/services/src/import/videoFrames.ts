// Video reference import (Roadmap 18, 12/18). A video becomes a frame layer of JPEG pictures, one
// per sampled frame, plus an optional WAV of its soundtrack. Decoding runs on the same
// FfmpegSession as video export: the desktop app's native ffmpeg or ffmpeg.wasm in the browser.
// The argv builders are pure so the desktop app can check every token it is asked to run.
import type { FfmpegSession } from '../platform/host';

/** At most this many pictures per import, whatever the clip length and rate. */
export const VIDEO_MAX_FRAMES = 600;
export const VIDEO_MAX_FPS = 60;
export const VIDEO_MAX_WIDTH = 3840;
/** Biggest video file read into memory: ffmpeg.wasm copies it into a 2 GB heap. */
export const VIDEO_MAX_BYTES = 512 * 1024 * 1024;
export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'ogv'] as const;
/** The soundtrack's WAV: mono 22.05 kHz keeps a ten-minute clip under the audio import limit. */
export const VIDEO_AUDIO_RATE = 22050;
export const VIDEO_FRAME_PATTERN = 'frame_%05d.jpg';
export const VIDEO_AUDIO_NAME = 'audio.wav';

export interface VideoFrameOptions {
  /** Pictures per second to sample. */
  fps: number;
  /** Widest picture; narrower videos keep their size. Height follows, kept even. */
  maxWidth: number;
  /** Seconds into the clip to start from. */
  start?: number;
  /** Seconds to read. Absent = to the end (still capped by maxFrames). */
  duration?: number;
  /** Absent = VIDEO_MAX_FRAMES. */
  maxFrames?: number;
}

const clampNum = (n: number | undefined, lo: number, hi: number, fallback: number): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;

/** Seconds as ffmpeg reads them: plain decimals, at most millisecond precision. */
const secs = (n: number): string => String(Math.round(n * 1000) / 1000);

/** The input file name for a video: a bare, safe name keeping a known extension. */
export function videoInputName(fileName: string): string {
  const ext = /\.([A-Za-z0-9]{2,4})$/.exec(fileName)?.[1]?.toLowerCase();
  return `input.${ext && (VIDEO_EXTENSIONS as readonly string[]).includes(ext) ? ext : 'mp4'}`;
}

/** Normalized options: everything in range, so the argv and the reader agree. */
export function normalizeVideoOptions(opts: VideoFrameOptions): Required<Omit<VideoFrameOptions, 'duration'>> & { duration?: number } {
  const fps = Math.round(clampNum(opts.fps, 1, VIDEO_MAX_FPS, 12) * 1000) / 1000;
  const maxWidth = 2 * Math.round(clampNum(opts.maxWidth, 16, VIDEO_MAX_WIDTH, 1280) / 2);
  const start = clampNum(opts.start, 0, 24 * 3600, 0);
  const maxFrames = Math.round(clampNum(opts.maxFrames, 1, VIDEO_MAX_FRAMES, VIDEO_MAX_FRAMES));
  const duration = opts.duration === undefined ? undefined : clampNum(opts.duration, 1 / fps, 24 * 3600, 1);
  return { fps, maxWidth, start, maxFrames, ...(duration !== undefined ? { duration } : {}) };
}

/** Frames the import will produce at most. */
export function videoFrameBudget(opts: VideoFrameOptions): number {
  const o = normalizeVideoOptions(opts);
  return o.duration === undefined ? o.maxFrames : Math.min(o.maxFrames, Math.max(1, Math.ceil(o.duration * o.fps)));
}

function seekArgs(o: ReturnType<typeof normalizeVideoOptions>): string[] {
  return [...(o.start > 0 ? ['-ss', secs(o.start)] : []), ...(o.duration !== undefined ? ['-t', secs(o.duration)] : [])];
}

/** argv: sample `input` at fps, scale down to maxWidth, write numbered JPEGs. */
export function videoFrameArgs(input: string, opts: VideoFrameOptions): string[] {
  const o = normalizeVideoOptions(opts);
  return [
    ...seekArgs(o),
    '-i', input,
    '-vf', `fps=${o.fps},scale=w='min(${o.maxWidth},iw)':h=-2`,
    '-frames:v', String(videoFrameBudget(o)),
    '-q:v', '3',
    VIDEO_FRAME_PATTERN,
  ];
}

/** argv: the same stretch of the soundtrack as a mono 16-bit WAV. */
export function videoAudioArgs(input: string, opts: VideoFrameOptions): string[] {
  const o = normalizeVideoOptions(opts);
  // Without -t, stop where the pictures stop.
  const span = o.duration ?? videoFrameBudget(o) / o.fps;
  return [
    ...(o.start > 0 ? ['-ss', secs(o.start)] : []),
    '-t', secs(span),
    '-i', input,
    '-vn', '-ac', '1', '-ar', String(VIDEO_AUDIO_RATE), '-c:a', 'pcm_s16le',
    VIDEO_AUDIO_NAME,
  ];
}

/** The name ffmpeg gives picture `i` (0-based). */
export const videoFrameName = (i: number): string => `frame_${String(i + 1).padStart(5, '0')}.jpg`;

export interface VideoFramesResult {
  /** JPEG bytes in order, named for the library. */
  frames: Array<{ name: string; bytes: Uint8Array }>;
  /** The soundtrack WAV, when asked for and the clip has one. */
  audio?: Uint8Array;
}

export interface ExtractVideoOptions extends VideoFrameOptions {
  /** Also extract the soundtrack. */
  audio?: boolean;
  /** Names pictures "<stem> 001"…; defaults to "frame". */
  stem?: string;
  onProgress?: (p: number) => void;
}

/** Decodes a video into pictures (and optionally its soundtrack) on an ffmpeg session. The
 *  caller owns the session and terminates it. Throws when the video yields no pictures. */
export async function extractVideoFrames(session: FfmpegSession, fileName: string, bytes: Uint8Array, opts: ExtractVideoOptions): Promise<VideoFramesResult> {
  const input = videoInputName(fileName);
  const budget = videoFrameBudget(opts);
  const stem = (opts.stem ?? 'frame').trim() || 'frame';
  await session.writeFile(input, bytes);
  const progress = opts.onProgress;
  // The soundtrack first, so the picture decode carries the progress bar to the end.
  let audio: Uint8Array | undefined;
  if (opts.audio) {
    try {
      await session.exec(videoAudioArgs(input, opts));
      const wav = await session.readFile(VIDEO_AUDIO_NAME);
      if (wav.length > 44) audio = wav; // a bare header = no soundtrack
      await session.deleteFile(VIDEO_AUDIO_NAME).catch(() => undefined);
    } catch {
      // No audio stream: ffmpeg fails to map one. The pictures still import.
    }
    progress?.(0.1);
  }
  await session.exec(videoFrameArgs(input, opts), progress ? (p) => progress((opts.audio ? 0.1 : 0) + p * (opts.audio ? 0.85 : 0.95)) : undefined);
  const frames: VideoFramesResult['frames'] = [];
  for (let i = 0; i < budget; i++) {
    let data: Uint8Array;
    try {
      data = await session.readFile(videoFrameName(i));
    } catch {
      break; // the clip ended before the budget
    }
    if (data.length === 0) break;
    frames.push({ name: `${stem} ${String(i + 1).padStart(3, '0')}`, bytes: data });
    await session.deleteFile(videoFrameName(i)).catch(() => undefined);
  }
  if (frames.length === 0) throw new Error('No pictures could be read from this video.');
  await session.deleteFile(input).catch(() => undefined);
  progress?.(1);
  return { frames, ...(audio ? { audio } : {}) };
}
