// Captions (roadmap 19, spec 2026-12-16-captions-design): SRT and WebVTT subtitle tracks on the
// movie's (master) timeline. Parsing, writing, the cue at a time, and the burned-in SVG overlay
// for video frames. Pure; the runtime imports `captionTextAt` only.
import type { CaptionCue, CaptionTrack, ProjectMeta } from './types';

const TIME_RE = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function parseTime(s: string): number | null {
  const m = TIME_RE.exec(s.trim());
  if (!m) return null;
  const [, h, min, sec, frac] = m;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(sec) + Number(frac.padEnd(3, '0')) / 1000;
}

/** Strip the markup a caption may carry (<i>, <b>, <v Speaker>, {\an8}) down to plain text. */
function plainText(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/** Parse SRT or WebVTT text into cues (sorted by start). Malformed blocks are skipped; throws
 *  when nothing usable is there. */
export function parseCaptions(text: string): CaptionCue[] {
  const body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = body.split(/\n{2,}/);
  const cues: CaptionCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue; // WEBVTT header, NOTE, STYLE, REGION, or junk
    if (/^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const [a, b] = lines[at].split('-->');
    const start = parseTime(a);
    const end = parseTime((b ?? '').trim().split(/\s+/)[0] ?? '');
    if (start === null || end === null || !(end > start)) continue;
    const content = lines.slice(at + 1).map(plainText).filter(Boolean).join('\n');
    if (!content) continue;
    cues.push({ start, end, text: content });
  }
  if (cues.length === 0) throw new Error('No captions found: expected SRT or WebVTT cues like "00:00:01,000 --> 00:00:03,000".');
  return cues.sort((x, y) => x.start - y.start || x.end - y.end);
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
function formatTime(t: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${sep}${pad(ms % 1000, 3)}`;
}

export function captionsToSrt(cues: readonly CaptionCue[]): string {
  return cues.map((c, i) => `${i + 1}\n${formatTime(c.start, ',')} --> ${formatTime(c.end, ',')}\n${c.text}\n`).join('\n');
}

export function captionsToVtt(cues: readonly CaptionCue[]): string {
  return `WEBVTT\n\n${cues.map((c) => `${formatTime(c.start, '.')} --> ${formatTime(c.end, '.')}\n${c.text}\n`).join('\n')}`;
}

/** The text shown at master time `t` (overlapping cues stack in start order), or ''. */
export function captionTextAt(track: CaptionTrack | undefined, t: number): string {
  if (!track) return '';
  const out: string[] = [];
  for (const c of track.cues) {
    if (c.start > t) break;
    if (t < c.end) out.push(c.text);
  }
  return out.join('\n');
}

/** The track the player and video use: the one marked default, else the first. */
export function defaultCaptionTrack(tracks: readonly CaptionTrack[] | undefined): CaptionTrack | undefined {
  if (!tracks?.length) return undefined;
  return tracks.find((t) => t.default) ?? tracks[0];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Burned-in captions for a video frame: an SVG group (white text on a dark band, bottom centre,
 *  in artboard units) to append to the frame's root. '' when no cue shows. Width is estimated
 *  from the character count, so the band is generous rather than exact. */
export function captionOverlaySvg(text: string, meta: Pick<ProjectMeta, 'width' | 'height'>): string {
  if (!text) return '';
  const size = Math.max(10, Math.round(meta.height / 18));
  const maxChars = Math.max(10, Math.floor((meta.width * 0.9) / (size * 0.55)));
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let cur = '';
    for (const word of para.split(/\s+/)) {
      if (cur && (cur + ' ' + word).length > maxChars) {
        lines.push(cur);
        cur = word;
      } else cur = cur ? `${cur} ${word}` : word;
    }
    if (cur) lines.push(cur);
  }
  const lineH = size * 1.25;
  const padX = size * 0.5;
  const padY = size * 0.3;
  const widest = Math.min(meta.width * 0.96, Math.max(...lines.map((l) => l.length)) * size * 0.55 + padX * 2);
  const boxH = lines.length * lineH + padY * 2;
  const bottom = meta.height - size * 0.8;
  const x = meta.width / 2;
  const top = bottom - boxH;
  const r = (n: number) => Math.round(n * 100) / 100;
  const tspans = lines.map((l, i) => `<tspan x="${r(x)}" y="${r(top + padY + lineH * (i + 0.8))}">${esc(l)}</tspan>`).join('');
  return (
    `<g data-savig-captions="">` +
    `<rect x="${r(x - widest / 2)}" y="${r(top)}" width="${r(widest)}" height="${r(boxH)}" rx="${r(size * 0.2)}" fill="#000" fill-opacity="0.72"/>` +
    `<text text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${size}" fill="#fff">${tspans}</text>` +
    `</g>`
  );
}
