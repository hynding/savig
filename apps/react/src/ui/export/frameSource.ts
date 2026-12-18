// Frame pipeline for browser video export (spec §3/§4). The export markup is parsed ONCE into
// a DETACHED document (never inserted into the live DOM); applyProjectFrame — the SAME
// frame-baker the node rasterizer, exported player, and editor use — bakes each master time
// onto it (multi-scene + crossfade/dip transitions correct by construction), then the
// serialized string round-trips through <img> onto a canvas.
// Documented caveat (spec §4): SVG loaded via <img> never fetches external subresources —
// identical to the node resvg raster; native SVG filters (tint) DO rasterize here.
import { captionOverlaySvg, captionTextAt, defaultCaptionTrack, type Project } from '@savig/engine';
import { renderProjectDocument } from '@savig/services/export/renderDocument';
import { applyProjectFrame } from '@savig/runtime/frame';
import { resolvePathLengths } from '@savig/services/export/pathLength';

export interface FrameSource {
  frameSvg(t: number): string;
}

/** `captions`: burn the project's default caption track into each frame (roadmap 19). */
export function createFrameSource(project: Project, opts: { captions?: boolean } = {}): FrameSource {
  const track = opts.captions ? defaultCaptionTrack(project.captions) : undefined;
  const markup = renderProjectDocument(project);
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = doc.documentElement;
  // The node-raster recipe (core/node/render.ts): every [data-savig-object] element by id.
  const nodes = new Map<string, Element>();
  for (const el of Array.from(doc.querySelectorAll('[data-savig-object]'))) {
    const id = el.getAttribute('data-savig-object');
    if (id) nodes.set(id, el);
  }
  const serializer = new XMLSerializer();
  return {
    frameSvg(t: number): string {
      applyProjectFrame(svg, nodes, project, t);
      // Bake pathLength-normalized dashes/trims/text offsets to absolute units on a copy, so the
      // video matches the PNG/GIF raster and never depends on a browser's pathLength support.
      const frame = svg.cloneNode(true) as Element;
      resolvePathLengths(frame);
      const out = serializer.serializeToString(frame);
      const overlay = track ? captionOverlaySvg(captionTextAt(track, t), project.meta) : '';
      return overlay ? out.replace(/<\/svg>\s*$/, `${overlay}</svg>`) : out;
    },
  };
}

/** Browser-only half (canvas + <img>; exercised by the e2e — jsdom has neither). The blob URL
 *  is ALWAYS revoked (spec §8 hygiene). Background is filled first: JPEG has no alpha. A
 *  'transparent' background skips the fill and returns a PNG instead (transparent video). */
export function rasterizeSvgFrame(svg: string, width: number, height: number, background: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  return new Promise<Blob>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d')!;
        // 'transparent' (roadmap 20, transparent video): no fill, PNG keeps the alpha channel.
        const alpha = background === 'transparent';
        if (!alpha) {
          ctx.fillStyle = background;
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);
        const done = (b: Blob | null) => (b ? resolve(b) : reject(new Error('canvas.toBlob returned null')));
        if (alpha) canvas.toBlob(done, 'image/png');
        else canvas.toBlob(done, 'image/jpeg', 0.92);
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
