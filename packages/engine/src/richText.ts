// Rich text (roadmap 17, spec 2026-12-15-rich-text-design): wrapping, paragraphs, alignment, line
// spacing and per-character styles for a text asset. ONE layout and ONE markup builder are shared
// by the export string, the editor Stage and the runtime DOM update, so preview, export and raster
// can't drift.
//
// Layout is deterministic: line breaks come from the asset's baked `breaks` (measured with real
// fonts by the editor / agent tools) or, when absent, from estimated glyph widths. Alignment is
// done by SVG itself (text-anchor on each line, textLength for justify), so no renderer needs to
// measure glyphs to draw a laid-out text.
//
// SVG mapping: <text> carries the block style; each line is a <tspan x y> (a new text chunk, so
// text-anchor aligns every line); a run with its own style is a nested <tspan>. Rich text uses the
// alphabetic baseline at `baseline` (half-leading + 0.8 em ascent) so mixed sizes share a baseline.
// A text with a per-character animator nests one <tspan data-savig-unit> per (line, unit) piece.
import { fmt } from './transform';
import { sampleTextAnimator, textUnits, type TextUnitAttrs, type TextUnitPose } from './textAnimator';
import type { TextAnimator, TextAsset, TextAlign, TextSpanStyle, TextStyleRange } from './types';

export const DEFAULT_LINE_HEIGHT = 1.2;
/** Estimated ascent as a fraction of the font size (where the baseline sits below the top). */
export const TEXT_ASCENT = 0.8;
/** The DOM-less advance estimate, in em (matches `estimateTextBox`). */
export const ESTIMATE_ADVANCE = 0.6;
export const TEXT_MAX_WIDTH = 100000;
export const TEXT_MAX_LINE_HEIGHT = 10;
export const TEXT_MAX_STYLES = 10000;

export const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right', 'justify'];

/** A character's full style. */
export interface ResolvedTextStyle {
  fontSize: number;
  fontFamily?: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fill: string;
  letterSpacing: number;
}

/** True when the text needs the rich layout (any rich field, or a newline in its content). A
 *  text without them keeps its original one-line markup byte for byte. */
export function isRichText(a: TextAsset): boolean {
  return (
    a.width !== undefined ||
    a.align !== undefined ||
    a.lineHeight !== undefined ||
    a.paragraphSpacing !== undefined ||
    a.bold !== undefined ||
    a.italic !== undefined ||
    a.underline !== undefined ||
    a.letterSpacing !== undefined ||
    (a.styles !== undefined && a.styles.length > 0) ||
    a.field !== undefined ||
    a.content.includes('\n')
  );
}

export function baseTextStyle(a: TextAsset): ResolvedTextStyle {
  return {
    fontSize: a.fontSize,
    fontFamily: a.fontFamily,
    bold: a.bold === true,
    italic: a.italic === true,
    underline: a.underline === true,
    fill: a.fill,
    letterSpacing: a.letterSpacing ?? 0,
  };
}

function applyRange(s: ResolvedTextStyle, r: TextStyleRange): ResolvedTextStyle {
  return {
    fontSize: r.fontSize ?? s.fontSize,
    fontFamily: r.fontFamily ?? s.fontFamily,
    bold: r.bold ?? s.bold,
    italic: r.italic ?? s.italic,
    underline: r.underline ?? s.underline,
    fill: r.fill ?? s.fill,
    letterSpacing: r.letterSpacing ?? s.letterSpacing,
  };
}

export function sameTextStyle(a: ResolvedTextStyle, b: ResolvedTextStyle): boolean {
  return (
    a.fontSize === b.fontSize &&
    a.fontFamily === b.fontFamily &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.fill === b.fill &&
    a.letterSpacing === b.letterSpacing
  );
}

/** The style of every code point of the content (ranges applied in order, later wins). */
export function textStylesPerChar(a: TextAsset): ResolvedTextStyle[] {
  const n = Array.from(a.content).length;
  const base = baseTextStyle(a);
  const out: ResolvedTextStyle[] = new Array(n).fill(base);
  for (const r of a.styles ?? []) {
    const s = Math.max(0, r.start);
    const e = Math.min(n, r.end);
    for (let i = s; i < e; i++) out[i] = applyRange(out[i], r);
  }
  return out;
}

/** The style at a code point (used by editors for "the selection's style"). */
export function textStyleAt(a: TextAsset, index: number): ResolvedTextStyle {
  const per = textStylesPerChar(a);
  return per[Math.max(0, Math.min(per.length - 1, index))] ?? baseTextStyle(a);
}

/** Advance width of `text` in `style`, excluding letter spacing. */
export type TextRunMeasure = (text: string, style: ResolvedTextStyle) => number;

/** The DOM-less advance estimate (0.6 em per character; bold a little wider). */
export const estimateRunWidth: TextRunMeasure = (text, style) =>
  Array.from(text).length * style.fontSize * ESTIMATE_ADVANCE * (style.bold ? 1.08 : 1);

/** A host's real run measurer (the editor's SVG text, Node's resvg): the advance of `text` in
 *  `style` (letter spacing excluded), or null when it can't measure. Module-ref registry, like the
 *  interaction package's text measurers; unregistered = the estimate. */
export type TextRunMeasurer = (text: string, style: ResolvedTextStyle) => number | null;

let runMeasurer: TextRunMeasurer | null = null;

export function setTextRunMeasurer(m: TextRunMeasurer | null): void {
  runMeasurer = m;
}

export function getTextRunMeasurer(): TextRunMeasurer | null {
  return runMeasurer;
}

/** The registered run measurer with the estimate as fallback. */
export const measureTextRun: TextRunMeasure = (text, style) => {
  const w = runMeasurer?.(text, style);
  return typeof w === 'number' && Number.isFinite(w) && w >= 0 ? w : estimateRunWidth(text, style);
};

/** Width of code points [s, e) with their styles (letter spacing included). */
function rangeWidth(chars: string[], styles: ResolvedTextStyle[], s: number, e: number, measure: TextRunMeasure): number {
  let w = 0;
  let i = s;
  while (i < e) {
    let j = i + 1;
    while (j < e && sameTextStyle(styles[j], styles[i])) j++;
    w += measure(chars.slice(i, j).join(''), styles[i]) + styles[i].letterSpacing * (j - i);
    i = j;
  }
  return w;
}

const isSpace = (ch: string) => ch === ' ' || ch === '\t';

/** Paragraph ranges [start, end) (end excludes the newline). */
function paragraphs(chars: string[]): [number, number][] {
  const out: [number, number][] = [];
  let s = 0;
  chars.forEach((ch, i) => {
    if (ch === '\n') {
      out.push([s, i]);
      s = i + 1;
    }
  });
  out.push([s, chars.length]);
  return out;
}

/** Greedy word wrap: the code-point offsets where soft lines start, for a text with `width`.
 *  Words wider than the box break between characters. [] without `width`. */
export function computeTextBreaks(a: TextAsset, measure: TextRunMeasure = estimateRunWidth): number[] {
  if (a.width === undefined) return [];
  const width = a.width;
  const chars = Array.from(a.content);
  const styles = textStylesPerChar(a);
  const out: number[] = [];
  for (const [ps, pe] of paragraphs(chars)) {
    let lineStart = ps;
    let lineW = 0;
    let i = ps;
    while (i < pe) {
      // Token: a word plus its trailing spaces (leading spaces form their own token).
      let j = i;
      if (isSpace(chars[j])) {
        while (j < pe && isSpace(chars[j])) j++;
      } else {
        while (j < pe && !isSpace(chars[j])) j++;
        while (j < pe && isSpace(chars[j])) j++;
      }
      let visEnd = j;
      while (visEnd > i && isSpace(chars[visEnd - 1])) visEnd--;
      const visW = rangeWidth(chars, styles, i, visEnd, measure);
      if (lineW + visW > width && i > lineStart && visEnd > i) {
        out.push(i);
        lineStart = i;
        lineW = 0;
      }
      if (visW > width && visEnd > i) {
        // A word wider than the box: break between characters.
        let k = i;
        while (k < visEnd) {
          const cw = rangeWidth(chars, styles, k, k + 1, measure);
          if (lineW + cw > width && k > lineStart) {
            out.push(k);
            lineStart = k;
            lineW = 0;
          }
          lineW += cw;
          k++;
        }
        lineW += rangeWidth(chars, styles, visEnd, j, measure);
      } else {
        lineW += rangeWidth(chars, styles, i, j, measure);
      }
      i = j;
    }
  }
  return out;
}

/** True for a well-formed `breaks` list for this content. */
export function validTextBreaks(breaks: unknown, contentLength: number): breaks is number[] {
  if (!Array.isArray(breaks)) return false;
  let prev = 0;
  for (const b of breaks) {
    if (typeof b !== 'number' || !Number.isInteger(b) || b <= prev || b >= contentLength) return false;
    prev = b;
  }
  return true;
}

export interface TextLayoutLine {
  /** Code-point range of the line's drawn characters [start, end) (trailing spaces and the
   *  newline left out). */
  start: number;
  end: number;
  /** Top of the line box and its baseline, in the text's local y. */
  top: number;
  baseline: number;
  height: number;
  /** The line's largest font size. */
  size: number;
  /** Where the line's text-anchor point sits. */
  x: number;
  /** Stretch the line to `width` (justify, except a paragraph's last line). */
  justify: boolean;
  paragraphEnd: boolean;
}

export interface TextLayout {
  lines: TextLayoutLine[];
  /** Total height of the block. */
  height: number;
  anchor: 'start' | 'middle' | 'end';
  align: TextAlign;
}

export function textAlignOf(a: TextAsset): TextAlign {
  if (a.align) return a.align;
  return a.textAnchor === 'middle' ? 'center' : a.textAnchor === 'end' ? 'right' : 'left';
}

/** Lay a text out into lines (deterministic: baked breaks, else the estimate). */
export function layoutText(a: TextAsset, measure: TextRunMeasure = estimateRunWidth): TextLayout {
  const chars = Array.from(a.content);
  const styles = textStylesPerChar(a);
  const base = baseTextStyle(a);
  const align = textAlignOf(a);
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
  const width = a.width;
  const lh = a.lineHeight ?? DEFAULT_LINE_HEIGHT;
  const soft = width === undefined ? [] : validTextBreaks(a.breaks, chars.length) ? a.breaks! : computeTextBreaks(a, measure);
  const x = width === undefined ? 0 : anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0;
  const lines: TextLayoutLine[] = [];
  let top = 0;
  const paras = paragraphs(chars);
  paras.forEach(([ps, pe], pIndex) => {
    const starts = [ps, ...soft.filter((b) => b > ps && b < pe)];
    starts.forEach((s, k) => {
      const lineEnd = k + 1 < starts.length ? starts[k + 1] : pe;
      let e = lineEnd;
      while (e > s && isSpace(chars[e - 1])) e--;
      let size = 0;
      for (let i = s; i < lineEnd; i++) size = Math.max(size, styles[i].fontSize);
      if (size === 0) size = (s < chars.length ? styles[s] : base).fontSize;
      const height = size * lh;
      const paragraphEnd = k === starts.length - 1;
      let hasGap = false;
      for (let i = s; i < e; i++) if (isSpace(chars[i])) hasGap = true;
      lines.push({
        start: s,
        end: e,
        top,
        baseline: top + (size * (lh - 1)) / 2 + size * TEXT_ASCENT,
        height,
        size,
        x,
        justify: align === 'justify' && width !== undefined && !paragraphEnd && hasGap && e > s,
        paragraphEnd,
      });
      top += height;
      if (paragraphEnd && pIndex < paras.length - 1) top += a.paragraphSpacing ?? 0;
    });
  });
  return { lines, height: top, anchor, align };
}

/** The local-space box of a laid-out text (x from the alignment, y from 0). With `width` the box
 *  is the wrap box; without it the widest line, measured with `measure`. */
export function richTextBox(a: TextAsset, measure: TextRunMeasure = estimateRunWidth): { x: number; y: number; width: number; height: number } {
  const layout = layoutText(a, measure);
  if (a.width !== undefined) return { x: 0, y: 0, width: a.width, height: layout.height };
  const chars = Array.from(a.content);
  const styles = textStylesPerChar(a);
  let w = 0;
  for (const l of layout.lines) w = Math.max(w, rangeWidth(chars, styles, l.start, l.end, measure));
  const x = layout.anchor === 'middle' ? -w / 2 : layout.anchor === 'end' ? -w : 0;
  return { x, y: 0, width: w, height: layout.height };
}

/** One animator piece: the part of unit `unit` that sits on one line. */
export interface TextPiece {
  line: number;
  unit: number;
  start: number;
  end: number;
}

/** The (line, unit) pieces of a laid-out text, in drawing order. */
export function textPieces(a: TextAsset, by: TextAnimator['by'], layout: TextLayout = layoutText(a)): TextPiece[] {
  const unitOf: number[] = [];
  textUnits(a.content, by).forEach((u, i) => {
    Array.from(u).forEach(() => unitOf.push(i));
  });
  const out: TextPiece[] = [];
  layout.lines.forEach((l, li) => {
    let i = l.start;
    while (i < l.end) {
      let j = i + 1;
      while (j < l.end && unitOf[j] === unitOf[i]) j++;
      out.push({ line: li, unit: unitOf[i], start: i, end: j });
      i = j;
    }
  });
  return out;
}

/** The tspan attributes of every piece, in DOM order (dx/dy are relative to the previous piece on
 *  the same line: each line's tspan restarts the position). */
export function textPieceAttrs(pieces: TextPiece[], poses: TextUnitPose[]): TextUnitAttrs[] {
  let px = 0;
  let py = 0;
  let line = -1;
  return pieces.map((p) => {
    if (p.line !== line) {
      line = p.line;
      px = 0;
      py = 0;
    }
    const pose = poses[p.unit] ?? { opacity: 1, dx: 0, dy: 0, rotation: 0 };
    const a = { dx: fmt(pose.dx - px), dy: fmt(pose.dy - py), rotate: fmt(pose.rotation), opacity: fmt(pose.opacity) };
    px = pose.dx;
    py = pose.dy;
    return a;
  });
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Attributes for a run whose style differs from the block's (only the differing properties). */
function styleAttrs(s: ResolvedTextStyle, base: ResolvedTextStyle): string {
  let out = '';
  if (s.fontSize !== base.fontSize) out += ` font-size="${fmt(s.fontSize)}"`;
  if (s.fontFamily !== base.fontFamily && s.fontFamily) out += ` font-family="${esc(s.fontFamily)}"`;
  if (s.bold !== base.bold) out += ` font-weight="${s.bold ? 'bold' : 'normal'}"`;
  if (s.italic !== base.italic) out += ` font-style="${s.italic ? 'italic' : 'normal'}"`;
  if (s.underline !== base.underline && s.underline) out += ' text-decoration="underline"';
  if (s.fill !== base.fill) out += ` fill="${esc(s.fill)}"`;
  if (s.letterSpacing !== base.letterSpacing) out += ` letter-spacing="${fmt(s.letterSpacing)}"`;
  return out;
}

/** Block-level attributes for the <text> element of a rich text (font-size … text-anchor). */
export function richTextAttrs(a: TextAsset): string {
  const align = textAlignOf(a);
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
  const stroke = a.stroke && a.stroke !== 'none' ? ` stroke="${esc(a.stroke)}" stroke-width="${fmt(a.strokeWidth ?? 1)}"` : '';
  const family = a.fontFamily ? ` font-family="${esc(a.fontFamily)}"` : '';
  return (
    `font-size="${fmt(a.fontSize)}"${family} fill="${esc(a.fill)}"${stroke}` +
    (anchor !== 'start' ? ` text-anchor="${anchor}"` : '') +
    (a.bold ? ' font-weight="bold"' : '') +
    (a.italic ? ' font-style="italic"' : '') +
    (a.underline ? ' text-decoration="underline"' : '') +
    (a.letterSpacing ? ` letter-spacing="${fmt(a.letterSpacing)}"` : '')
  );
}

/** The styled runs of code points [s, e). */
function runsMarkup(chars: string[], styles: ResolvedTextStyle[], base: ResolvedTextStyle, s: number, e: number): string {
  let out = '';
  let i = s;
  while (i < e) {
    let j = i + 1;
    while (j < e && sameTextStyle(styles[j], styles[i])) j++;
    const text = esc(chars.slice(i, j).join(''));
    const attrs = styleAttrs(styles[i], base);
    out += attrs ? `<tspan${attrs}>${text}</tspan>` : text;
    i = j;
  }
  return out;
}

/** The inner markup of a rich text's <text>: one <tspan x y> per line. `unitAttrs` (from
 *  `textPieceAttrs`) adds the per-character animator's piece tspans. */
export function richTextInnerMarkup(
  a: TextAsset,
  animator?: { by: TextAnimator['by']; attrs: TextUnitAttrs[] },
  measure: TextRunMeasure = estimateRunWidth,
): string {
  const layout = layoutText(a);
  const chars = Array.from(a.content);
  const styles = textStylesPerChar(a);
  const base = baseTextStyle(a);
  const pieces = animator ? textPieces(a, animator.by, layout) : null;
  let pieceIndex = 0;
  return layout.lines
    .map((l, li) => {
      // Justify widens the gaps between words (word-spacing), from the line's natural width
      // measured with `measure` (real fonts where the host registered them).
      let just = '';
      if (l.justify) {
        let gaps = 0;
        for (let i = l.start; i < l.end; i++) if (isSpace(chars[i]) && !isSpace(chars[i - 1] ?? ' ')) gaps++;
        const extra = (a.width! - rangeWidth(chars, styles, l.start, l.end, measure)) / Math.max(1, gaps);
        if (gaps > 0 && extra > 0) just = ` word-spacing="${fmt(extra)}"`;
      }
      let body = '';
      if (pieces) {
        while (pieceIndex < pieces.length && pieces[pieceIndex].line === li) {
          const p = pieces[pieceIndex];
          const at = animator!.attrs[pieceIndex];
          body +=
            `<tspan data-savig-unit="${pieceIndex}" dx="${at?.dx ?? '0'}" dy="${at?.dy ?? '0'}" rotate="${at?.rotate ?? '0'}" fill-opacity="${at?.opacity ?? '1'}" stroke-opacity="${at?.opacity ?? '1'}">` +
            runsMarkup(chars, styles, base, p.start, p.end) +
            '</tspan>';
          pieceIndex++;
        }
      } else {
        body = runsMarkup(chars, styles, base, l.start, l.end);
      }
      return `<tspan x="${fmt(l.x)}" y="${fmt(l.baseline)}"${just}>${body}</tspan>`;
    })
    .join('');
}

/** The whole <text> element of a rich text, posed at `time` for an animator. */
export function richTextSvg(
  a: TextAsset,
  animator: { by: TextAnimator['by']; attrs: TextUnitAttrs[] } | undefined,
  measure: TextRunMeasure = estimateRunWidth,
): string {
  return `<text x="0" y="0" ${richTextAttrs(a)}>${richTextInnerMarkup(a, animator, measure)}</text>`;
}

/** A rich text's animator piece attributes at `time` (what the runtime writes each frame). */
export function richTextAnimatorAttrs(a: TextAsset, anim: TextAnimator, time: number): TextUnitAttrs[] {
  return textPieceAttrs(textPieces(a, anim.by), sampleTextAnimator(anim, a.content, time));
}

/** The <text> element of a rich text for an object (its animator posed at `time`). */
export function richTextElement(a: TextAsset, anim: TextAnimator | undefined, time: number, measure: TextRunMeasure = estimateRunWidth): string {
  return richTextSvg(a, anim ? { by: anim.by, attrs: richTextAnimatorAttrs(a, anim, time) } : undefined, measure);
}

// ── Editing helpers (roadmap 17 slice 2) ─────────────────────────────────────────────────────

const STYLE_KEYS = ['fontSize', 'fontFamily', 'bold', 'italic', 'underline', 'fill', 'letterSpacing'] as const;

/** Canonical style ranges: the fewest ranges that give every character its current style, each
 *  carrying only what differs from the block style. Absent when no character differs. */
export function normalizeTextStyles(a: TextAsset): TextAsset {
  const per = textStylesPerChar(a);
  const base = baseTextStyle(a);
  const out: TextStyleRange[] = [];
  let i = 0;
  while (i < per.length) {
    let j = i + 1;
    while (j < per.length && sameTextStyle(per[j], per[i])) j++;
    if (!sameTextStyle(per[i], base)) {
      const r: TextStyleRange = { start: i, end: j };
      for (const k of STYLE_KEYS) if (per[i][k] !== base[k]) (r as unknown as Record<string, unknown>)[k] = per[i][k];
      out.push(r);
    }
    i = j;
  }
  const next = { ...a };
  if (out.length > 0) next.styles = out;
  else delete next.styles;
  return next;
}

/** Block-style fields kept absent at their defaults (parity: a plain text stays plain). */
function tidyBlock(a: TextAsset): TextAsset {
  const next = { ...a };
  if (next.bold === false) delete next.bold;
  if (next.italic === false) delete next.italic;
  if (next.underline === false) delete next.underline;
  if (next.letterSpacing === 0) delete next.letterSpacing;
  return next;
}

/** Apply `patch` to code points [start, end); with an empty or full range, to the whole block
 *  (the block style changes and the ranges lose those properties). */
export function applyTextStyle(a: TextAsset, start: number, end: number, patch: TextSpanStyle): TextAsset {
  const n = Array.from(a.content).length;
  const s = Math.max(0, Math.min(n, start));
  const e = Math.max(s, Math.min(n, end));
  const keys = STYLE_KEYS.filter((k) => patch[k] !== undefined);
  if (keys.length === 0) return a;
  if (e <= s || (s === 0 && e === n)) {
    const next: TextAsset = { ...a };
    for (const k of keys) (next as unknown as Record<string, unknown>)[k] = patch[k];
    if (next.styles) {
      next.styles = next.styles.map((r) => {
        const c = { ...r };
        for (const k of keys) delete (c as unknown as Record<string, unknown>)[k];
        return c;
      });
    }
    return normalizeTextStyles(tidyBlock(next));
  }
  return normalizeTextStyles({ ...a, styles: [...(a.styles ?? []), { start: s, end: e, ...patch }] });
}

/** Style ranges after the content changes from `before` to `after` (one edited region: the
 *  common prefix and suffix stay put). Typed text takes the style of the character before it. */
export function remapTextStyles(before: string, after: string, styles: TextStyleRange[] | undefined): TextStyleRange[] | undefined {
  if (!styles || styles.length === 0) return styles;
  const a = Array.from(before);
  const b = Array.from(after);
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let sfx = 0;
  while (sfx < a.length - p && sfx < b.length - p && a[a.length - 1 - sfx] === b[b.length - 1 - sfx]) sfx++;
  const oldEnd = a.length - sfx;
  const newEnd = b.length - sfx;
  const delta = b.length - a.length;
  // A pure insertion at a range's start stays outside it (it takes the style before it); a
  // replacement that starts there keeps the range's style.
  const mapStart = (x: number) => (x < p ? x : x === p ? (p === oldEnd ? newEnd : p) : x >= oldEnd ? x + delta : newEnd);
  const mapEnd = (x: number) => (x < p ? x : x >= oldEnd ? x + delta : x === p && p === oldEnd ? newEnd : p);
  const out = styles
    .map((r) => ({ ...r, start: mapStart(r.start), end: Math.max(mapStart(r.start), r.end === p && oldEnd === p ? newEnd : mapEnd(r.end)) }))
    .filter((r) => r.end > r.start);
  return out;
}

/** Replace a text's content, keeping its styles on the characters they were on. */
export function setTextContent(a: TextAsset, content: string): TextAsset {
  if (content === a.content) return a;
  const styles = remapTextStyles(a.content, content, a.styles);
  const next: TextAsset = { ...a, content };
  if (styles && styles.length > 0) next.styles = styles;
  else delete next.styles;
  delete next.breaks;
  return normalizeTextStyles(next);
}

/** UTF-16 offset (a textarea's selection) → code-point offset. */
export function codePointOffset(s: string, utf16: number): number {
  return Array.from(s.slice(0, Math.max(0, utf16))).length;
}
