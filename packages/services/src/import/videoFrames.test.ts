import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FfmpegSession } from '../platform/host';
import { sniffImage } from './importImage';
import {
  extractVideoFrames,
  normalizeVideoOptions,
  videoAudioArgs,
  videoFrameArgs,
  videoFrameBudget,
  videoFrameName,
  videoInputName,
  VIDEO_MAX_FRAMES,
} from './videoFrames';

describe('video frame argv', () => {
  it('samples, scales and caps', () => {
    expect(videoFrameArgs('input.mp4', { fps: 12, maxWidth: 640 })).toEqual([
      '-i', 'input.mp4', '-vf', "fps=12,scale=w='min(640,iw)':h=-2", '-frames:v', String(VIDEO_MAX_FRAMES), '-q:v', '3', 'frame_%05d.jpg',
    ]);
    expect(videoFrameArgs('input.mov', { fps: 10, maxWidth: 641, start: 1.5, duration: 2 })).toEqual([
      '-ss', '1.5', '-t', '2', '-i', 'input.mov', '-vf', "fps=10,scale=w='min(642,iw)':h=-2", '-frames:v', '20', '-q:v', '3', 'frame_%05d.jpg',
    ]);
  });

  it('clamps hostile options', () => {
    const o = normalizeVideoOptions({ fps: 1e9, maxWidth: -5, start: Number.NaN, maxFrames: 1e9 });
    expect(o).toEqual({ fps: 60, maxWidth: 16, start: 0, maxFrames: VIDEO_MAX_FRAMES });
    expect(videoFrameBudget({ fps: 24, maxWidth: 100, duration: 0.5 })).toBe(12);
    expect(videoFrameBudget({ fps: 24, maxWidth: 100, duration: 1000 })).toBe(VIDEO_MAX_FRAMES);
  });

  it('cuts the same stretch of audio', () => {
    expect(videoAudioArgs('input.webm', { fps: 10, maxWidth: 100, start: 2, maxFrames: 30 })).toEqual([
      '-ss', '2', '-t', '3', '-i', 'input.webm', '-vn', '-ac', '1', '-ar', '22050', '-c:a', 'pcm_s16le', 'audio.wav',
    ]);
  });

  it('names inputs safely', () => {
    expect(videoInputName('My Clip.MOV')).toBe('input.mov');
    expect(videoInputName('../../etc/passwd')).toBe('input.mp4');
    expect(videoInputName('x.exe')).toBe('input.mp4');
    expect(videoFrameName(0)).toBe('frame_00001.jpg');
  });
});

/** A session on a temp folder and the system ffmpeg, like the desktop app's. */
function nativeSession(): FfmpegSession & { dir: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'savig-vid-'));
  return {
    dir,
    native: true,
    writeFile: async (name, data) => writeFileSync(path.join(dir, name), data),
    exec: async (args) => {
      const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', ...args], { cwd: dir });
      if (r.status !== 0) throw new Error(String(r.stderr));
    },
    readFile: async (name) => new Uint8Array(readFileSync(path.join(dir, name))),
    deleteFile: async (name) => unlinkSync(path.join(dir, name)),
    terminate: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const clip = new Uint8Array(readFileSync(path.resolve(__dirname, '../../../../e2e/fixtures/clip.webm')));

describe.skipIf(!hasFfmpeg)('extractVideoFrames on a real ffmpeg', () => {
  it('reads pictures and the soundtrack', async () => {
    const s = nativeSession();
    try {
      const progress: number[] = [];
      const res = await extractVideoFrames(s, 'clip.webm', clip, { fps: 4, maxWidth: 80, audio: true, stem: 'clip', onProgress: (p) => progress.push(p) });
      expect(res.frames.length).toBe(4);
      expect(res.frames[0].name).toBe('clip 001');
      const info = sniffImage(res.frames[0].bytes);
      expect(info).toMatchObject({ mimeType: 'image/jpeg', width: 80, height: 60 });
      expect(res.audio && new TextDecoder().decode(res.audio.slice(0, 4))).toBe('RIFF');
      expect(progress.at(-1)).toBe(1);
    } finally {
      s.terminate();
    }
  });

  it('stops at the frame cap and tolerates a missing soundtrack', async () => {
    const s = nativeSession();
    try {
      // A silent clip: a picture-only stream.
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=10:duration=1', '-c:v', 'libvpx', 'silent.webm'], { cwd: s.dir });
      const silent = new Uint8Array(readFileSync(path.join(s.dir, 'silent.webm')));
      const res = await extractVideoFrames(s, 'silent.webm', silent, { fps: 10, maxWidth: 640, maxFrames: 3, audio: true });
      expect(res.frames.length).toBe(3);
      expect(res.audio).toBeUndefined();
      expect(sniffImage(res.frames[0].bytes)).toMatchObject({ width: 64, height: 48 });
    } finally {
      s.terminate();
    }
  });

  it('fails clearly on a file that is not a video', async () => {
    const s = nativeSession();
    try {
      await expect(extractVideoFrames(s, 'x.mp4', new Uint8Array([1, 2, 3]), { fps: 4, maxWidth: 80 })).rejects.toThrow();
    } finally {
      s.terminate();
    }
  });
});
