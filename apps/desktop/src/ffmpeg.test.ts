import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { concatListText, concatMuxArgs, segmentEncodeArgs, singlePassArgs, singlePassMuxArgs, type VideoArgsSpec } from '../../../packages/services/src/export/videoArgs';
import { videoAudioArgs, videoFrameArgs } from '../../../packages/services/src/import/videoFrames';
import { FfmpegJobs, isSafeName, parseProgressFrame, probeFfmpeg, resolveFfmpegPath, validateConcatList, validateFfmpegArgs } from './ffmpeg';

describe('validateFfmpegArgs', () => {
  const specs: VideoArgsSpec[] = [
    { format: 'mp4', fps: 30, frameCount: 90, hasAudio: true },
    { format: 'mp4', fps: 24, frameCount: 48, hasAudio: false, h264Encoder: 'h264_videotoolbox', width: 1920, height: 1080 },
    { format: 'mp4', fps: 24, frameCount: 48, hasAudio: true, h264Encoder: 'h264_mf', width: 640, height: 360 },
    { format: 'webm', fps: 60, frameCount: 600, hasAudio: true },
    { format: 'webm', fps: 30, frameCount: 9000, hasAudio: true, native: true, h264Encoder: 'h264_videotoolbox', width: 1280, height: 720 },
    // Transparent video (roadmap 20).
    { format: 'webm', fps: 30, frameCount: 90, hasAudio: true, native: true, alpha: true },
    { format: 'mov', fps: 30, frameCount: 90, hasAudio: true, native: true, alpha: true },
    { format: 'mov', fps: 25, frameCount: 50, hasAudio: false, native: true },
  ];
  it('accepts every argv videoArgs builds', () => {
    for (const spec of specs) {
      for (const argv of [segmentEncodeArgs(spec, { index: 3, frames: 60 }), concatMuxArgs(spec), singlePassArgs(spec), singlePassMuxArgs({ ...spec, format: 'webm' })]) {
        expect(validateFfmpegArgs(argv)).toEqual(argv);
      }
    }
  });
  it('accepts every argv video import builds', () => {
    for (const opts of [{ fps: 12, maxWidth: 1280 }, { fps: 29.97, maxWidth: 3840, start: 12.25, duration: 8 }, { fps: 1e6, maxWidth: 1, start: -3 }]) {
      for (const argv of [videoFrameArgs('input.mov', opts), videoAudioArgs('input.mov', opts)]) {
        expect(validateFfmpegArgs(argv)).toEqual(argv);
      }
    }
  });
  it('refuses paths, protocols and unknown flags', () => {
    for (const bad of [
      ['-i', '/etc/passwd', 'out.mp4'],
      ['-i', '../x.jpg', 'out.mp4'],
      ['-i', 'concat:a|b', 'out.mp4'],
      ['-i', 'frame%05d.jpg', '/tmp/out.mp4'],
      ['-i', 'frame%05d.jpg', 'out.sh'],
      ['-filter_complex', 'x', 'out.mp4'],
      ['-f', 'lavfi', '-i', 'color', 'out.mp4'],
      ['-c:v', 'libx264; rm', 'out.mp4'],
      ['-framerate'],
      ['-i', 'input.mp4', '-vf', 'movie=/etc/passwd', 'frame_%05d.jpg'],
      ['-i', 'input.mp4', '-vf', "fps=12,scale=w='min(640,iw)':h=-2,drawtext=x", 'frame_%05d.jpg'],
      ['-ss', '1;2', '-i', 'input.mp4', 'frame_%05d.jpg'],
      'not-an-array',
    ]) {
      expect(() => validateFfmpegArgs(bad)).toThrow();
    }
  });
  it('checks names and concat lists', () => {
    expect(isSafeName('seg_001.mp4')).toBe(true);
    expect(isSafeName('.hidden')).toBe(false);
    expect(isSafeName('a/b')).toBe(false);
    expect(isSafeName('a..b')).toBe(false);
    expect(validateConcatList(concatListText({ format: 'mp4', fps: 30, frameCount: 300, hasAudio: false }))).toBe(true);
    expect(validateConcatList("file '/etc/passwd'\n")).toBe(false);
    expect(validateConcatList("file 'a'\nffconcat version 1.0\n")).toBe(false);
  });
});

describe('ffmpeg discovery', () => {
  it('prefers SAVIG_FFMPEG_PATH, then the bundled copy, then PATH', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'savig-ff-'));
    const bundled = path.join(dir, 'res', 'ffmpeg');
    const onPath = path.join(dir, 'bin');
    for (const d of [bundled, onPath]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(bundled, 'ffmpeg'), '');
    writeFileSync(path.join(onPath, 'ffmpeg'), '');
    const explicit = path.join(onPath, 'ffmpeg');
    expect(resolveFfmpegPath(path.join(dir, 'res'), { SAVIG_FFMPEG_PATH: explicit, PATH: onPath }, 'linux')).toBe(explicit);
    expect(resolveFfmpegPath(path.join(dir, 'res'), { SAVIG_FFMPEG_PATH: path.join(dir, 'missing') }, 'linux')).toBeNull();
    expect(resolveFfmpegPath(path.join(dir, 'res'), { PATH: onPath }, 'linux')).toBe(path.join(bundled, 'ffmpeg'));
    expect(resolveFfmpegPath(path.join(dir, 'nothing'), { PATH: onPath }, 'linux')).toBe(path.join(onPath, 'ffmpeg'));
    expect(resolveFfmpegPath(path.join(dir, 'nothing'), { PATH: '' }, 'linux')).toBeNull();
  });
  it('reports an unusable ffmpeg as unavailable', async () => {
    expect(await probeFfmpeg(null)).toMatchObject({ available: false });
    expect(await probeFfmpeg('/definitely/not/ffmpeg')).toMatchObject({ available: false });
  });
  it('parses progress frames', () => {
    expect(parseProgressFrame('frame=3\nfps=0.0\nprogress=continue\nframe=12\n')).toBe(12);
    expect(parseProgressFrame('fps=1\n')).toBeNull();
  });
});

const systemFfmpeg = resolveFfmpegPath('/nonexistent');

describe.skipIf(!systemFfmpeg)('FfmpegJobs with a real ffmpeg', () => {
  // A 16x16 grey JPEG.
  const jpeg = Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAQABABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AJ//2Q==',
    'base64',
  );

  it('encodes, reports progress, reads back and cleans up', async () => {
    const info = await probeFfmpeg(systemFfmpeg);
    expect(info.available).toBe(true);
    const jobs = new FfmpegJobs(() => systemFfmpeg);
    const id = await jobs.open(1);
    await expect(jobs.write(2, id, 'x.jpg', new Uint8Array([1]))).rejects.toThrow(/unknown export/);
    await expect(jobs.write(1, id, '../x.jpg', new Uint8Array([1]))).rejects.toThrow(/bad file name/);
    for (let i = 0; i < 4; i++) await jobs.write(1, id, `frame${String(i).padStart(5, '0')}.jpg`, new Uint8Array(jpeg));
    const spec: VideoArgsSpec = { format: 'mp4', fps: 4, frameCount: 4, hasAudio: false, ...(info.h264 && info.h264 !== 'libx264' ? { h264Encoder: info.h264, width: 16, height: 16 } : {}) };
    const frames: number[] = [];
    await jobs.exec(1, id, segmentEncodeArgs(spec, { index: 0, frames: 4 }), (f) => frames.push(f));
    expect(frames.at(-1)).toBe(4);
    await jobs.write(1, id, 'list.txt', new TextEncoder().encode(concatListText(spec)));
    await jobs.exec(1, id, concatMuxArgs(spec), () => {});
    const out = await jobs.read(1, id, 'out.mp4');
    expect(new TextDecoder().decode(out.subarray(4, 8))).toBe('ftyp');
    await jobs.close(1, id);
    await expect(jobs.read(1, id, 'out.mp4')).rejects.toThrow(/unknown export/);
  });

  it('a failing encode rejects with ffmpeg\'s message', async () => {
    const jobs = new FfmpegJobs(() => systemFfmpeg);
    const id = await jobs.open(1);
    await expect(jobs.exec(1, id, ['-framerate', '4', '-i', 'missing%05d.jpg', 'out.mp4'], () => {})).rejects.toThrow(/ffmpeg failed/);
    await jobs.closeAll();
  });
});
