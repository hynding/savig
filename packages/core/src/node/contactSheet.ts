/** Contact sheets for agents (roadmap 15 slice 3): several moments of the animation in one PNG,
 *  each labeled with its time and frame, so an agent can check timing and poses at a glance.
 *  Each frame is rasterized on its own (`renderFramePng`, faithful by construction) and laid out
 *  as an <image> in a small wrapper SVG, which resvg rasterizes once. Wrapping rasters, not frame
 *  SVGs, keeps the export's def ids from colliding across cells. */
import { Resvg } from '@resvg/resvg-js';
import { computeProjectDuration } from '@savig/engine';
import type { Project } from '@savig/engine';
import { renderFramePng, type Region } from './render';

export interface ContactSheetOpts {
  /** How many evenly spaced moments, first frame to last (default 9, max 48). Ignored with `times`. */
  count?: number;
  /** Exact times in seconds (max 48). */
  times?: number[];
  /** Cells per row (default: as square as possible). */
  columns?: number;
  /** Cell width in px (default 200, 40..800). */
  cellWidth?: number;
  /** Zoom every cell to this part of the artboard. */
  region?: Region;
  /** Paint behind each frame (default white). */
  background?: string;
}

export interface ContactSheet {
  png: Uint8Array;
  times: number[];
  columns: number;
  rows: number;
  width: number;
  height: number;
}

export const CONTACT_SHEET_MAX = 48;
const GAP = 8;
const LABEL = 18;

/** Evenly spaced frames from the first to the last (not past the end, where nothing is shown),
 *  as times in seconds. Snapped to whole frames so labels match the editor's timeline. */
export function contactSheetTimes(project: Project, count: number): number[] {
  const n = Math.max(1, Math.min(CONTACT_SHEET_MAX, Math.floor(count)));
  const fps = project.meta.fps;
  const lastFrame = Math.max(0, Math.round(computeProjectDuration(project) * fps) - 1);
  return Array.from({ length: n }, (_, i) => {
    const frame = n === 1 ? 0 : Math.round((i * lastFrame) / (n - 1));
    return Math.round((frame / fps) * 1000) / 1000;
  });
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function renderContactSheet(project: Project, opts: ContactSheetOpts = {}): ContactSheet {
  const times = opts.times ?? contactSheetTimes(project, opts.count ?? 9);
  if (times.length === 0) throw new Error('savig/core: a contact sheet needs at least one time');
  if (times.length > CONTACT_SHEET_MAX) throw new Error(`savig/core: a contact sheet holds at most ${CONTACT_SHEET_MAX} frames`);
  if (!times.every((t) => Number.isFinite(t) && t >= 0)) throw new Error('savig/core: contact sheet times must be numbers >= 0');
  const cellW = Math.round(Math.max(40, Math.min(800, opts.cellWidth ?? 200)));
  const box = opts.region ?? { x: 0, y: 0, width: project.meta.width, height: project.meta.height };
  const cellH = Math.max(1, Math.round((cellW * box.height) / box.width));
  const columns = Math.max(1, Math.min(times.length, Math.floor(opts.columns ?? Math.ceil(Math.sqrt(times.length)))));
  const rows = Math.ceil(times.length / columns);
  const width = columns * cellW + (columns + 1) * GAP;
  const height = rows * (cellH + LABEL) + (rows + 1) * GAP;
  const fps = project.meta.fps;
  const cells = times.map((t, i) => {
    const png = renderFramePng(project, t, { width: cellW, region: opts.region, background: opts.background ?? 'white' });
    const x = GAP + (i % columns) * (cellW + GAP);
    const y = GAP + Math.floor(i / columns) * (cellH + LABEL + GAP);
    const label = `${+t.toFixed(3)}s · frame ${Math.round(t * fps)}`;
    return (
      `<image x="${x}" y="${y}" width="${cellW}" height="${cellH}" preserveAspectRatio="none" href="data:image/png;base64,${Buffer.from(png).toString('base64')}"/>` +
      `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="none" stroke="#999" stroke-width="1"/>` +
      `<text x="${x + 2}" y="${y + cellH + 13}" font-family="sans-serif" font-size="12" fill="#222">${esc(label)}</text>`
    );
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#e8e8e8"/>${cells.join('')}</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: 'original' } }).render().asPng();
  return { png: new Uint8Array(png), times, columns, rows, width, height };
}
