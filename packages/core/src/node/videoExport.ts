// Headless video export (roadmap 20, transparent video): the same ffmpeg argv as the editor
// (services export/videoArgs), driven by a system ffmpeg over PNG frames from the Node renderer.
// Synchronous, like every other Node render the MCP tools call. Silent: the Node renderer has no
// sound mixer, so the editor is the place for videos with sound.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeProjectDuration } from '@savig/engine';
import type { Project } from '@savig/engine';
import { evenDim, parseFfmpegEncoders, pickH264Encoder, singlePassArgs, videoMime, type VideoArgsSpec, type VideoFormat } from '@savig/services';
import { renderFrameRgba } from './render';
import { encodePng } from './spriteSheet';
import { findFfmpeg } from './video';

export const NODE_VIDEO_MAX_FRAMES = 3600;
export const VIDEO_FORMATS: readonly VideoFormat[] = ['mp4', 'webm', 'mov'];

export interface NodeVideoOpts {
  format: VideoFormat;
  /** Default the project's fps (1..60). */
  fps?: number;
  /** Output width in px (default the artboard's, 16..3840); height follows the artboard. */
  width?: number;
  /** Keep the alpha channel (WebM VP9 alpha, MOV ProRes 4444). Refused for MP4. */
  transparent?: boolean;
  /** Paint behind opaque frames (default white). */
  background?: string;
}

export interface NodeVideoRender {
  bytes: Uint8Array;
  mime: string;
  frameCount: number;
  fps: number;
  width: number;
  height: number;
  /** The video codec ffmpeg used. */
  codec: string;
}

/** Render the whole project to a video file with a system ffmpeg. Throws a clear error without
 *  one, or when it lacks the encoder the format needs. */
export function renderVideo(project: Project, opts: NodeVideoOpts, ffmpeg = findFfmpeg()): NodeVideoRender {
  if (!VIDEO_FORMATS.includes(opts.format)) throw new Error(`savig/core: video format must be one of ${VIDEO_FORMATS.join(', ')}`);
  if (opts.transparent && opts.format === 'mp4') throw new Error('savig/core: MP4 has no transparency; use webm or mov');
  if (!ffmpeg) throw new Error('savig/core: video export needs ffmpeg (install it, or set SAVIG_FFMPEG_PATH)');
  const duration = computeProjectDuration(project);
  if (duration <= 0) throw new Error('savig/core: nothing to export: the project has zero duration');
  const fps = Math.max(1, Math.min(60, Math.round(opts.fps ?? project.meta.fps)));
  const width = evenDim(Math.max(16, Math.min(3840, Math.round(opts.width ?? project.meta.width))));
  const height = evenDim(Math.round((width * project.meta.height) / project.meta.width));
  const frameCount = Math.max(1, Math.round(duration * fps));
  if (frameCount > NODE_VIDEO_MAX_FRAMES) throw new Error(`savig/core: ${frameCount} frames is over the ${NODE_VIDEO_MAX_FRAMES}-frame limit; lower the fps`);

  const encoders = parseFfmpegEncoders(execFileSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true, timeout: 15000 }));
  const spec: VideoArgsSpec = { format: opts.format, fps, frameCount, hasAudio: false, native: true, width, height, ...(opts.transparent ? { alpha: true } : {}) };
  if (opts.format === 'mp4') {
    const h264 = pickH264Encoder(encoders);
    if (!h264) throw new Error('savig/core: this ffmpeg has no H.264 encoder; export webm or mov');
    spec.h264Encoder = h264;
  }
  const codec = opts.format === 'mp4' ? spec.h264Encoder! : opts.format === 'webm' ? 'libvpx-vp9' : 'prores_ks';
  if (!encoders.includes(codec)) throw new Error(`savig/core: this ffmpeg has no ${codec} encoder for ${opts.format}`);

  const dir = mkdtempSync(path.join(os.tmpdir(), 'savig-export-'));
  try {
    const background = opts.transparent ? 'transparent' : (opts.background ?? 'white');
    for (let i = 0; i < frameCount; i++) {
      const img = renderFrameRgba(project, i / fps, { width, background });
      writeFileSync(path.join(dir, `frame${String(i).padStart(5, '0')}.png`), encodePng(img.width, img.height, img.pixels));
    }
    // PNG frames always (lossless; opaque ones carry the background): point the input at them.
    const argv = singlePassArgs(spec).map((a) => (a === 'frame%05d.jpg' ? 'frame%05d.png' : a));
    try {
      execFileSync(ffmpeg, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', ...argv], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, timeout: 30 * 60_000 });
    } catch (err) {
      const msg = String((err as { stderr?: unknown }).stderr ?? (err as Error).message).trim().split('\n').slice(-2).join(' ');
      throw new Error(`savig/core: ffmpeg could not encode the ${opts.format} (${msg})`);
    }
    const bytes = new Uint8Array(readFileSync(path.join(dir, `out.${opts.format}`)));
    return { bytes, mime: videoMime(opts.format), frameCount, fps, width, height, codec };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
