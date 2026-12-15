import { computeTextBreaks, measureTextRun } from '@savig/engine';
import type { LocalRect, PathData, TextAsset } from '@savig/engine';

/** Everything that affects glyph metrics for a text asset (mirrors the Stage's `<text>`
 *  attributes: x=0 y=0, dominant-baseline text-before-edge, plus these). */
export interface TextMeasureInput {
  content: string;
  fontSize: number;
  fontFamily?: string;
  textAnchor?: 'start' | 'middle' | 'end';
}

/** Returns the text's local-space bbox, or null when real measurement is unavailable (no DOM,
 *  jsdom without getBBox, …) — callers then fall back to `estimateTextBox`. */
export type TextMeasurer = (t: TextMeasureInput) => LocalRect | null;

// Module-ref registry (the `stageCursor` precedent): the neutral interaction package cannot
// touch the DOM, so the app layer registers a real glyph measurer at bootstrap and the text
// branch of `resolveObjectAnchor` consults it. Unregistered ⇒ byte-identical legacy estimate.
let measurer: TextMeasurer | null = null;

export function setTextMeasurer(m: TextMeasurer | null): void {
  measurer = m;
}

export function getTextMeasurer(): TextMeasurer | null {
  return measurer;
}

/** Where each character of a text starts, in the text's local x (after `textAnchor`): one entry
 *  per code point of `Array.from(content)`, plus one more for where the text ends. Null when real
 *  measurement is unavailable; callers then use `estimateCharStarts`. Break Apart uses it to split
 *  a text into letters that land exactly where they were drawn. */
export type TextCharMeasurer = (t: TextMeasureInput) => number[] | null;

/** One filled outline region (a primary ring plus extra rings, drawn even-odd) in the text's local
 *  coordinates (the Stage draws text at x=0 y=0 with dominant-baseline text-before-edge). */
export interface TextOutlineRegion {
  path: PathData;
  rings: PathData[];
}

/** Turns a text into filled outlines, or null when this environment can't (no fonts / canvas). */
export type TextOutliner = (t: TextMeasureInput) => TextOutlineRegion[] | null;

let charMeasurer: TextCharMeasurer | null = null;
let outliner: TextOutliner | null = null;

export function setTextCharMeasurer(m: TextCharMeasurer | null): void {
  charMeasurer = m;
}

export function getTextCharMeasurer(): TextCharMeasurer | null {
  return charMeasurer;
}

export function setTextOutliner(o: TextOutliner | null): void {
  outliner = o;
}

export function getTextOutliner(): TextOutliner | null {
  return outliner;
}

/** The DOM-less fallback for `TextCharMeasurer`: the same 0.6 em advance `estimateTextBox` uses. */
export function estimateCharStarts(t: TextMeasureInput): number[] {
  const chars = Array.from(t.content);
  const adv = t.fontSize * 0.6;
  const width = chars.length * adv;
  const x0 = t.textAnchor === 'middle' ? -width / 2 : t.textAnchor === 'end' ? -width : 0;
  return [...chars.map((_, i) => x0 + i * adv), x0 + width];
}

/** Measured char starts when a measurer is registered and gives a well-formed answer, else the estimate. */
export function charStarts(t: TextMeasureInput): number[] {
  const n = Array.from(t.content).length;
  const measured = charMeasurer?.(t);
  if (measured && measured.length === n + 1 && measured.every(Number.isFinite)) return measured;
  return estimateCharStarts(t);
}

/** A stable key for an outline request (hosts that outline asynchronously pass results by key). */
export function textOutlineKey(t: TextMeasureInput): string {
  return `${t.fontSize}|${t.fontFamily ?? ''}|${t.textAnchor ?? 'start'}|${t.content}`;
}

/** A wrapped text's soft line breaks, measured with the registered fonts (or the estimate). The
 *  editor and agent tools store the result in `TextAsset.breaks`. Undefined without `width`. */
export function measureTextBreaks(asset: TextAsset): number[] | undefined {
  if (asset.width === undefined) return undefined;
  return computeTextBreaks(asset, measureTextRun);
}

/** A copy of `asset` with `breaks` matching its content and wrap width (the same object when
 *  nothing changes), so every renderer breaks lines where the author saw them. */
export function withMeasuredBreaks(asset: TextAsset): TextAsset {
  const next = measureTextBreaks(asset);
  const cur = asset.breaks;
  if (next === undefined) {
    if (cur === undefined) return asset;
    const rest = { ...asset };
    delete rest.breaks;
    return rest;
  }
  if (cur && cur.length === next.length && cur.every((b, i) => b === next[i])) return asset;
  return { ...asset, breaks: next };
}
