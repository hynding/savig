// Video reference import for agents (roadmap 18, 13/18): decode a video with a system ffmpeg
// through the same argv builders as the editor (services import/videoFrames). Synchronous, like
// every other Node render the MCP tools call.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VIDEO_AUDIO_NAME, videoAudioArgs, videoFrameArgs, videoFrameBudget, videoFrameName, videoInputName, type VideoFrameOptions } from '@savig/services';

/** The ffmpeg to run: SAVIG_FFMPEG_PATH, else one on PATH. Null when there is none. */
export function findFfmpeg(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.SAVIG_FFMPEG_PATH) return existsSync(env.SAVIG_FFMPEG_PATH) ? env.SAVIG_FFMPEG_PATH : null;
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (dir && existsSync(path.join(dir, exe))) return path.join(dir, exe);
  }
  return null;
}

export interface DecodedVideo {
  /** JPEG pictures in play order. */
  frames: Uint8Array[];
  /** Mono 16-bit WAV of the same stretch, when asked for and the clip has sound. */
  audio?: { bytes: Uint8Array; duration: number };
}

/** Seconds of a 16-bit PCM WAV, from its header. */
export function wavSeconds(bytes: Uint8Array): number {
  if (bytes.length < 44) return 0;
  const byteRate = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(28, true);
  return byteRate > 0 ? (bytes.length - 44) / byteRate : 0;
}

/** Decode a video's pictures and, with `audio`, its sound. Throws a clear error without an
 *  ffmpeg or when the file has no readable pictures. */
export function decodeVideo(fileName: string, bytes: Uint8Array, opts: VideoFrameOptions & { audio?: boolean }, ffmpeg = findFfmpeg()): DecodedVideo {
  if (!ffmpeg) throw new Error('savig/core: video import needs ffmpeg (install it, or set SAVIG_FFMPEG_PATH)');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'savig-video-'));
  const run = (args: string[]) =>
    execFileSync(ffmpeg, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', ...args], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, timeout: 10 * 60_000 });
  try {
    const input = videoInputName(fileName);
    writeFileSync(path.join(dir, input), bytes);
    let audio: DecodedVideo['audio'];
    if (opts.audio) {
      try {
        run(videoAudioArgs(input, opts));
        const wav = new Uint8Array(readFileSync(path.join(dir, VIDEO_AUDIO_NAME)));
        if (wav.length > 44) audio = { bytes: wav, duration: wavSeconds(wav) };
      } catch {
        // No sound stream: the pictures still import.
      }
    }
    try {
      run(videoFrameArgs(input, opts));
    } catch (err) {
      const msg = String((err as { stderr?: unknown }).stderr ?? (err as Error).message).trim().split('\n').slice(-2).join(' ');
      throw new Error(`savig/core: ffmpeg could not read "${fileName}" (${msg})`);
    }
    const frames: Uint8Array[] = [];
    for (let i = 0; i < videoFrameBudget(opts); i++) {
      const f = path.join(dir, videoFrameName(i));
      if (!existsSync(f)) break;
      frames.push(new Uint8Array(readFileSync(f)));
    }
    if (frames.length === 0) throw new Error(`savig/core: no pictures could be read from "${fileName}"`);
    return { frames, ...(audio ? { audio } : {}) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
