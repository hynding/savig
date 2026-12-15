// Browser APNG / animated WebP export (roadmap 17, spec 2026-12-15-apng-webp-export). Same frame
// pipeline as GIF export (createFrameSource + canvas rasterize), encoded losslessly by the
// streaming encoders in @savig/services: full alpha, identical frames merged, changed rectangles
// only. Operates on a snapshot taken at Export-click; cancel resolves null.
import { createApngEncoder, createWebpEncoder } from '@savig/services';
import { computeProjectDuration, type Project } from '@savig/engine';
import { createFrameSource } from './frameSource';
import { rasterizeSvgFrameRgba, type GifExportDeps } from './gifExport';

export type AnimatedImageFormat = 'apng' | 'webp';
export const ANIMATED_IMAGE_MAX_FPS = 60;
export const ANIMATED_IMAGE_MAX_WIDTH = 3840;

export interface AnimatedImageOptions {
  format: AnimatedImageFormat;
  fps: number;
  width: number;
  /** true = loop forever, false = play once. */
  loop: boolean;
  /** null / absent = transparent (the default); else a CSS color behind the artboard. */
  background?: string | null;
}

export interface AnimatedImageResult {
  bytes: Uint8Array;
  filename: string;
  mime: 'image/apng' | 'image/webp';
}

/** Frame plan: whole fps 1..60, width 16..3840, height from the artboard's aspect. */
export function animatedImagePlan(project: Project, opts: Pick<AnimatedImageOptions, 'fps' | 'width'>) {
  const duration = computeProjectDuration(project);
  const fps = Math.max(1, Math.min(ANIMATED_IMAGE_MAX_FPS, Math.round(Number.isFinite(opts.fps) ? opts.fps : project.meta.fps)));
  const width = Math.max(16, Math.min(ANIMATED_IMAGE_MAX_WIDTH, Math.round(Number.isFinite(opts.width) ? opts.width : project.meta.width)));
  const height = Math.max(1, Math.round((width * project.meta.height) / project.meta.width));
  const frameCount = duration > 0 ? Math.max(1, Math.round(duration * fps)) : 1;
  return { fps, width, height, frameCount, duration };
}

export async function exportAnimatedImage(
  project: Project,
  opts: AnimatedImageOptions,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  deps: Partial<GifExportDeps> = {},
): Promise<AnimatedImageResult | null> {
  const makeFrameSource = deps.makeFrameSource ?? createFrameSource;
  const rasterize = deps.rasterizeRgba ?? rasterizeSvgFrameRgba;
  const plan = animatedImagePlan(project, opts);
  if (plan.duration <= 0) throw new Error('Nothing to export: the project has zero duration.');
  const encoder = (opts.format === 'apng' ? createApngEncoder : createWebpEncoder)({ fps: plan.fps, loopCount: opts.loop ? 0 : 1 });
  const src = makeFrameSource(project);
  onProgress(0);
  for (let i = 0; i < plan.frameCount; i++) {
    if (signal.aborted) return null;
    const frame = await rasterize(src.frameSvg(i / plan.fps), plan.width, plan.height, opts.background ?? 'transparent');
    if (signal.aborted) return null;
    encoder.add(frame);
    onProgress((i + 1) / plan.frameCount);
  }
  const bytes = encoder.finish();
  return opts.format === 'apng'
    ? { bytes, filename: `${project.meta.name}.png`, mime: 'image/apng' }
    : { bytes, filename: `${project.meta.name}.webp`, mime: 'image/webp' };
}
