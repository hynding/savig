/** APNG / animated WebP and frame sequences for agents and the CLI (roadmap 17, specs
 *  2026-12-15-apng-webp-export and 2026-12-15-frame-sequence-export). Same encoders and frame plan
 *  as the editor (`@savig/services`); frames come from resvg (`renderFrameRgba`), so they match the
 *  other Node renders. Transparent by default, like the editor. */
import { computeProjectDuration } from '@savig/engine';
import type { Project } from '@savig/engine';
import { createApngEncoder, createWebpEncoder, planFrameSequence, zipFrameSequence, type FrameSequencePlan } from '@savig/services';
import { renderFrameRgba, renderFrameSvg } from './render';
import { encodePng } from './spriteSheet';

export type AnimatedImageFormat = 'apng' | 'webp';
export const NODE_ANIMATED_IMAGE_MAX_FPS = 60;
export const NODE_ANIMATED_IMAGE_MAX_WIDTH = 3840;
/** Safety cap on frames for one animated image (a minute at 30 fps). */
export const NODE_ANIMATED_IMAGE_MAX_FRAMES = 1800;

export interface AnimatedImageOpts {
  /** Frames per second (default the project fps, 1..60). */
  fps?: number;
  /** Output width in px (default the artboard width, 16..3840); height keeps the aspect. */
  width?: number;
  /** true (default) loops forever, false plays once. */
  loop?: boolean;
  /** Paint behind the artboard; default 'transparent'. */
  background?: string;
}

export interface AnimatedImageRender {
  bytes: Uint8Array;
  fps: number;
  width: number;
  height: number;
  frameCount: number;
}

/** Encode the project as a lossless APNG or animated WebP. Identical frames merge into one. */
export function renderAnimatedImage(project: Project, format: AnimatedImageFormat, opts: AnimatedImageOpts = {}): AnimatedImageRender {
  if (format !== 'apng' && format !== 'webp') throw new Error(`savig/core: unknown animated image format "${String(format)}" (apng or webp)`);
  const fps = Math.max(1, Math.min(NODE_ANIMATED_IMAGE_MAX_FPS, Math.round(opts.fps !== undefined && Number.isFinite(opts.fps) ? opts.fps : project.meta.fps)));
  const width = Math.max(16, Math.min(NODE_ANIMATED_IMAGE_MAX_WIDTH, Math.round(opts.width !== undefined && Number.isFinite(opts.width) ? opts.width : project.meta.width)));
  const duration = computeProjectDuration(project);
  const frameCount = duration > 0 ? Math.max(1, Math.round(duration * fps)) : 1;
  if (frameCount > NODE_ANIMATED_IMAGE_MAX_FRAMES) {
    throw new Error(`savig/core: ${frameCount} frames is over the ${NODE_ANIMATED_IMAGE_MAX_FRAMES}-frame limit; lower the fps`);
  }
  const encoder = (format === 'apng' ? createApngEncoder : createWebpEncoder)({ fps, loopCount: opts.loop === false ? 1 : 0 });
  let height = 0;
  for (let i = 0; i < frameCount; i++) {
    const f = renderFrameRgba(project, i / fps, { width, background: opts.background ?? 'transparent' });
    height = f.height;
    encoder.add({ width: f.width, height: f.height, pixels: f.pixels });
  }
  return { bytes: encoder.finish(), fps, width, height, frameCount };
}

export interface FrameSequenceRenderOpts {
  /** png (default) or svg. JPEG needs a browser encoder: use the editor. */
  format?: 'png' | 'svg' | 'jpeg';
  fps?: number;
  width?: number;
  /** 1-based inclusive frame range (default all). */
  from?: number;
  to?: number;
  /** PNG only: paint behind the artboard; default 'transparent'. */
  background?: string;
}

export interface FrameSequenceRender {
  plan: FrameSequencePlan;
  files: Array<{ name: string; bytes: Uint8Array }>;
  /** The frames in a `<stem>/` folder, zipped. */
  zip(): Uint8Array;
}

/** One PNG or SVG per frame, named `<stem>_0001.png` …, the same plan as the editor. */
export function renderFrameSequence(project: Project, opts: FrameSequenceRenderOpts = {}): FrameSequenceRender {
  const format = opts.format ?? 'png';
  if (format === 'jpeg') throw new Error('savig/core: JPEG frames need a browser encoder; use png or svg here, or the editor');
  const plan = planFrameSequence(project, { format, fps: opts.fps ?? project.meta.fps, width: opts.width ?? project.meta.width, from: opts.from, to: opts.to });
  const enc = new TextEncoder();
  const files = plan.frames.map((f) => {
    if (format === 'svg') return { name: f.name, bytes: enc.encode(renderFrameSvg(project, f.time)) };
    const img = renderFrameRgba(project, f.time, { width: plan.width, background: opts.background ?? 'transparent' });
    return { name: f.name, bytes: encodePng(img.width, img.height, img.pixels) };
  });
  return { plan, files, zip: () => zipFrameSequence(plan.stem, files, format) };
}
