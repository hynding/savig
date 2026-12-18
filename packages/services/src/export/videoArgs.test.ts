import { describe, expect, it } from 'vitest';
import { SEGMENT_SECONDS, h264Kbps, parseFfmpegEncoders, pickH264Encoder, videoCodecArgs, WEBM_MAX_FRAMES, concatListText, concatMuxArgs, evenDim, segmentEncodeArgs, segmentName, segmentPlan, singlePassArgs, singlePassMuxArgs, videoMime, videoFrameFileName } from './videoArgs';

describe('evenDim', () => {
  it('floors to even with a floor of 2', () => {
    expect(evenDim(1921)).toBe(1920);
    expect(evenDim(1920)).toBe(1920);
    expect(evenDim(1)).toBe(2);
  });
});

describe('segmentPlan', () => {
  it('splits frames into SEGMENT_SECONDS-sized segments with a short tail', () => {
    // 30fps, 5s -> 150 frames -> segments of 60,60,30
    expect(segmentPlan(150, 30)).toEqual([
      { index: 0, frames: 60 },
      { index: 1, frames: 60 },
      { index: 2, frames: 30 },
    ]);
    expect(SEGMENT_SECONDS).toBe(2);
  });
  it('a tiny project is one segment', () => {
    expect(segmentPlan(1, 30)).toEqual([{ index: 0, frames: 1 }]);
  });
});

describe('segmentEncodeArgs', () => {
  it('mp4: image2 in, x264 verbatim codec args, per-segment numbering from 0 (no -start_number)', () => {
    const args = segmentEncodeArgs({ format: 'mp4', fps: 30, frameCount: 150, hasAudio: true }, { index: 1, frames: 60 });
    expect(args).toEqual([
      '-framerate', '30', '-i', 'frame%05d.jpg', '-frames:v', '60',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
      'seg_001.mp4',
    ]);
    expect(args).not.toContain('-start_number');
  });
  it('webm: vp9 verbatim codec args, pinned off multithreaded code paths', () => {
    const args = segmentEncodeArgs({ format: 'webm', fps: 24, frameCount: 48, hasAudio: false }, { index: 0, frames: 48 });
    expect(args).toEqual([
      '-framerate', '24', '-i', 'frame%05d.jpg', '-frames:v', '48',
      '-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p',
      '-row-mt', '0', '-tile-columns', '0', '-threads', '1',
      'seg_000.webm',
    ]);
  });
});

describe('concat + mux', () => {
  it('list text names every segment in order', () => {
    expect(concatListText({ format: 'mp4', fps: 30, frameCount: 150, hasAudio: true })).toBe(
      "file 'seg_000.mp4'\nfile 'seg_001.mp4'\nfile 'seg_002.mp4'\n",
    );
  });
  it('mp4 with audio: PER-STREAM copy flags, aac 192k, +faststart, -shortest', () => {
    expect(concatMuxArgs({ format: 'mp4', fps: 30, frameCount: 150, hasAudio: true })).toEqual([
      '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'mix.wav',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest',
      'out.mp4',
    ]);
  });
  it('webm with audio: libopus 128k, no faststart', () => {
    expect(concatMuxArgs({ format: 'webm', fps: 30, frameCount: 150, hasAudio: true })).toEqual([
      '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'mix.wav',
      '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '128k', '-shortest',
      'out.webm',
    ]);
  });
  it('no-audio: wav input and every -c:a flag omitted', () => {
    const args = concatMuxArgs({ format: 'mp4', fps: 30, frameCount: 150, hasAudio: false });
    expect(args).toEqual([
      '-f', 'concat', '-safe', '0', '-i', 'list.txt',
      '-c:v', 'copy', '-movflags', '+faststart',
      'out.mp4',
    ]);
    expect(args).not.toContain('mix.wav');
    expect(args).not.toContain('-shortest');
  });
});

describe('singlePassArgs (webm single-pass ruling, spec §6 amendment) — VIDEO-ONLY', () => {
  it('webm with audio: encode is still vp9-only (no wav input), output goes to mid.webm — a second exec finishes it', () => {
    expect(singlePassArgs({ format: 'webm', fps: 30, frameCount: 90, hasAudio: true })).toEqual([
      '-framerate', '30', '-i', 'frame%05d.jpg', '-frames:v', '90',
      '-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p',
      '-row-mt', '0', '-tile-columns', '0', '-threads', '1',
      'mid.webm',
    ]);
  });
  it('webm without audio: same shape, output goes straight to out.webm (no second exec needed)', () => {
    const args = singlePassArgs({ format: 'webm', fps: 30, frameCount: 90, hasAudio: false });
    expect(args).toEqual([
      '-framerate', '30', '-i', 'frame%05d.jpg', '-frames:v', '90',
      '-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p',
      '-row-mt', '0', '-tile-columns', '0', '-threads', '1',
      'out.webm',
    ]);
    expect(args).not.toContain('mix.wav');
  });
  it('exports the 1800-frame cap', () => {
    expect(WEBM_MAX_FRAMES).toBe(1800);
  });
});

describe('singlePassMuxArgs (webm audio finish — vp9-free stream copy, spec §6 amendment)', () => {
  it('stream-copies mid.webm + mix.wav into out.webm — never re-encodes video, so it never touches the crash-prone simultaneous audio+video vp9 path', () => {
    expect(singlePassMuxArgs({ format: 'webm', fps: 30, frameCount: 90, hasAudio: true })).toEqual([
      '-i', 'mid.webm', '-i', 'mix.wav',
      '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '128k', '-shortest',
      'out.webm',
    ]);
  });
});

describe('videoMime + segmentName', () => {
  it('maps formats', () => {
    expect(videoMime('mp4')).toBe('video/mp4');
    expect(videoMime('webm')).toBe('video/webm');
    expect(segmentName('webm', 12)).toBe('seg_012.webm');
  });
});

describe('native H.264 encoders (desktop)', () => {
  const base = { format: 'mp4' as const, fps: 30, frameCount: 60, hasAudio: false, width: 1920, height: 1080 };
  it('absent or libx264 keeps the in-browser flags byte-for-byte (parity)', () => {
    const plain = segmentEncodeArgs({ format: 'mp4', fps: 30, frameCount: 60, hasAudio: false }, { index: 0, frames: 60 });
    expect(segmentEncodeArgs({ ...base, h264Encoder: 'libx264' }, { index: 0, frames: 60 })).toEqual(plain);
    expect(plain).toContain('libx264');
  });
  it('drives OS encoders by bitrate', () => {
    expect(videoCodecArgs({ ...base, h264Encoder: 'h264_videotoolbox' })).toEqual(['-c:v', 'h264_videotoolbox', '-b:v', '7465k', '-allow_sw', '1', '-pix_fmt', 'yuv420p']);
    expect(videoCodecArgs({ ...base, h264Encoder: 'h264_mf' })).toEqual(['-c:v', 'h264_mf', '-b:v', '7465k', '-pix_fmt', 'nv12']);
    expect(segmentEncodeArgs({ ...base, h264Encoder: 'libopenh264' }, { index: 0, frames: 60 })).toContain('libopenh264');
  });
  it('clamps the bitrate', () => {
    expect(h264Kbps(16, 16, 1)).toBe(1000);
    expect(h264Kbps(3840, 2160, 60)).toBe(50000);
  });
  it('native VP9 drops the wasm single-thread pins; absent keeps them (parity)', () => {
    expect(videoCodecArgs({ ...base, format: 'webm', native: true })).toEqual(['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p', '-row-mt', '1']);
    expect(videoCodecArgs({ ...base, format: 'webm' })).toContain('-threads');
  });
  it('webm ignores the H.264 encoder', () => {
    expect(videoCodecArgs({ ...base, format: 'webm', h264Encoder: 'h264_mf' })).toContain('libvpx-vp9');
  });
  it('parses -encoders output and picks the best H.264 encoder', () => {
    const text = [
      'Encoders:',
      ' V..... = Video',
      ' ------',
      ' V....D h264_mf              H264 via MediaFoundation (codec h264)',
      ' V....D libvpx-vp9           libvpx VP9 (codec vp9)',
      ' A....D aac                  AAC (Advanced Audio Coding)',
    ].join('\n');
    const names = parseFfmpegEncoders(text);
    expect(names).toEqual(['h264_mf', 'libvpx-vp9', 'aac']);
    expect(pickH264Encoder(names)).toBe('h264_mf');
    expect(pickH264Encoder([...names, 'libx264'])).toBe('libx264');
    expect(pickH264Encoder(['aac'])).toBeNull();
  });

  it('transparent video (roadmap 20): PNG in, VP9 alpha / ProRes 4444; MP4 ignores alpha', () => {
    const webm = segmentEncodeArgs({ format: 'webm', fps: 30, frameCount: 30, hasAudio: false, native: true, alpha: true }, { index: 0, frames: 30 });
    expect(webm.slice(0, 4)).toEqual(['-framerate', '30', '-i', 'frame%05d.png']);
    expect(webm).toEqual(expect.arrayContaining(['-auto-alt-ref', '0', '-pix_fmt', 'yuva420p']));
    expect(webm).not.toContain('yuv420p');
    const wasm = singlePassArgs({ format: 'webm', fps: 30, frameCount: 30, hasAudio: false, alpha: true });
    expect(wasm).toEqual(expect.arrayContaining(['frame%05d.png', 'yuva420p', '-threads', '1']));
    const mov = segmentEncodeArgs({ format: 'mov', fps: 24, frameCount: 24, hasAudio: true, alpha: true }, { index: 0, frames: 24 });
    expect(mov).toEqual(['-framerate', '24', '-i', 'frame%05d.png', '-frames:v', '24', '-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', 'seg_000.mov']);
    expect(segmentEncodeArgs({ format: 'mov', fps: 24, frameCount: 24, hasAudio: false }, { index: 0, frames: 24 })).toEqual(expect.arrayContaining(['frame%05d.jpg', '3', 'yuv422p10le']));
    expect(concatMuxArgs({ format: 'mov', fps: 24, frameCount: 24, hasAudio: true })).toEqual(expect.arrayContaining(['-c:a', 'pcm_s16le', 'out.mov']));
    const mp4 = segmentEncodeArgs({ format: 'mp4', fps: 30, frameCount: 30, hasAudio: false, alpha: true }, { index: 0, frames: 30 });
    expect(mp4).toContain('frame%05d.jpg');
    expect(videoFrameFileName({ format: 'webm', alpha: true }, 7)).toBe('frame00007.png');
    expect(videoFrameFileName({ format: 'mp4', alpha: true }, 7)).toBe('frame00007.jpg');
    expect(videoMime('mov')).toBe('video/quicktime');
  });
});
