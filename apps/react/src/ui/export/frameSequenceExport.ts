// Frame-sequence export (roadmap 17, spec 2026-12-15-frame-sequence-export): one PNG, JPEG or SVG
// per frame from the shared frame source. The dialog saves them as a zip on the web, or as a new
// folder on the desktop (platform `saveFolder`). Works on a snapshot; cancel resolves null.
import { planFrameSequence, type FrameSequenceFormat, type FrameSequencePlan } from '@savig/services';
import type { Project } from '@savig/engine';
import { createFrameSource, type FrameSource } from './frameSource';

export interface FrameSequenceExportOptions {
  format: FrameSequenceFormat;
  fps: number;
  width: number;
  /** JPEG quality 0.1..1 (default 0.92). */
  quality?: number;
  /** PNG / SVG: keep the background transparent (default). JPEG is always painted white. */
  transparent?: boolean;
  from?: number;
  to?: number;
}

export interface FrameSequenceExportResult {
  plan: FrameSequencePlan;
  files: Array<{ name: string; bytes: Uint8Array }>;
}

export interface FrameSequenceDeps {
  makeFrameSource: (project: Project) => FrameSource;
  /** Raster one frame's SVG to encoded image bytes. `background` null = transparent. */
  rasterize: (svg: string, width: number, height: number, background: string | null, mime: 'image/png' | 'image/jpeg', quality: number) => Promise<Uint8Array>;
}

const DEFAULT_DEPS: FrameSequenceDeps = { makeFrameSource: createFrameSource, rasterize: rasterizeToImage };

export async function exportFrameSequence(
  project: Project,
  opts: FrameSequenceExportOptions,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  deps: Partial<FrameSequenceDeps> = {},
): Promise<FrameSequenceExportResult | null> {
  const d = { ...DEFAULT_DEPS, ...deps };
  const plan = planFrameSequence(project, opts); // throws before any work on a bad range
  const quality = Math.max(0.1, Math.min(1, Number.isFinite(opts.quality) ? opts.quality! : 0.92));
  const background = opts.format === 'jpeg' ? 'white' : opts.transparent === false ? 'white' : null;
  const src = d.makeFrameSource(project);
  const enc = new TextEncoder();
  const files: FrameSequenceExportResult['files'] = [];
  onProgress(0);
  for (let i = 0; i < plan.frames.length; i++) {
    if (signal.aborted) return null;
    const f = plan.frames[i];
    let svg = src.frameSvg(f.time);
    let bytes: Uint8Array;
    if (plan.format === 'svg') {
      if (background) svg = withBackground(svg, background);
      bytes = enc.encode(svg);
    } else {
      bytes = await d.rasterize(svg, plan.width, plan.height, background, plan.format === 'png' ? 'image/png' : 'image/jpeg', quality);
    }
    if (signal.aborted) return null;
    files.push({ name: f.name, bytes });
    onProgress((i + 1) / plan.frames.length);
  }
  return { plan, files };
}

/** An SVG frame with a full-size background rect painted first. */
export function withBackground(svg: string, color: string): string {
  const safe = color.replace(/[^#a-zA-Z0-9(),.% ]/g, '');
  return svg.replace(/(<svg\b[^>]*>)/, `$1<rect width="100%" height="100%" fill="${safe}"/>`);
}

/** Browser-only (canvas + <img>; exercised by the e2e). The blob URL is always revoked. */
export function rasterizeToImage(svg: string, width: number, height: number, background: string | null, mime: 'image/png' | 'image/jpeg', quality: number): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  return new Promise<Uint8Array>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d')!;
        if (background) {
          ctx.fillStyle = background;
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (b) => (b ? void b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('canvas.toBlob returned null'))),
          mime,
          quality,
        );
      } catch (err) {
        reject(err as Error);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('frame SVG failed to decode'));
    };
    img.src = url;
  });
}
