// Rich text and text fields (roadmap 17 slice 4, spec 2026-12-15-rich-text-design), agent
// surface. Root scene, fail loud. Wrapped texts get their line breaks baked with the registered
// font metrics (resvg in Node once `installNodeTextMetrics` ran, the estimate otherwise), exactly
// as the editor bakes them.
import { applyTextStyle, isTextField, setTextContent, TEXT_ALIGNS, type Project, type TextAlign, type TextAsset, type TextField, type TextSpanStyle } from '@savig/engine';
import { withMeasuredBreaks } from '@savig/interaction';

/** Paragraph-level settings for a text block. `null` clears a setting (width null = auto width). */
export interface TextLayoutInput {
  width?: number | null;
  align?: TextAlign | null;
  lineHeight?: number | null;
  paragraphSpacing?: number | null;
}

export interface TextStyleInput extends TextLayoutInput, TextSpanStyle {
  /** Style only code points [start, end) of the content (default: the whole block). */
  start?: number;
  end?: number;
  /** Replace the content first (styles follow the edit). */
  content?: string;
}

function textAssetOf(project: Project, id: string): TextAsset {
  const obj = project.objects.find((o) => o.id === id);
  if (!obj) throw new Error(`savig/core: no object "${id}"`);
  const asset = project.assets.find((a) => a.id === obj.assetId);
  if (obj.isGroup || asset?.kind !== 'text') throw new Error(`savig/core: object "${id}" is not a text object`);
  return asset;
}

function putAsset(project: Project, asset: TextAsset): Project {
  const baked = withMeasuredBreaks(asset);
  return { ...project, assets: project.assets.map((a) => (a.id === asset.id ? baked : a)) };
}

const STYLE_KEYS = ['fontSize', 'fontFamily', 'bold', 'italic', 'underline', 'fill', 'letterSpacing'] as const;

/** Style a text object: character style (fontSize, fontFamily, bold, italic, underline, fill,
 *  letterSpacing) on the whole block or code points [start, end); paragraph settings (width,
 *  align, lineHeight, paragraphSpacing); optionally new content first. */
export function setTextStyle(project: Project, id: string, input: TextStyleInput): Project {
  let a = textAssetOf(project, id);
  if (input.content !== undefined) {
    if (typeof input.content !== 'string') throw new Error('savig/core: content must be a string');
    a = setTextContent(a, input.content);
  }
  const n = Array.from(a.content).length;
  const style: TextSpanStyle = {};
  for (const k of STYLE_KEYS) if (input[k] !== undefined) (style as Record<string, unknown>)[k] = input[k];
  if (style.fontSize !== undefined && !(Number.isFinite(style.fontSize) && style.fontSize > 0)) throw new Error('savig/core: fontSize must be > 0');
  if (style.letterSpacing !== undefined && !Number.isFinite(style.letterSpacing)) throw new Error('savig/core: letterSpacing must be a number');
  const ranged = input.start !== undefined || input.end !== undefined;
  const start = input.start ?? 0;
  const end = input.end ?? n;
  if (ranged && !(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= n && start < end)) {
    throw new Error(`savig/core: start/end must be whole code-point offsets with 0 <= start < end <= ${n}`);
  }
  if (Object.keys(style).length > 0) a = applyTextStyle(a, ranged ? start : 0, ranged ? end : 0, style);
  const next: TextAsset = { ...a };
  const layout = (k: keyof TextLayoutInput, ok: (v: unknown) => boolean, why: string) => {
    const v = input[k];
    if (v === undefined) return;
    if (v === null) delete next[k];
    else if (!ok(v)) throw new Error(`savig/core: ${k} ${why}`);
    else (next as unknown as Record<string, unknown>)[k] = v;
  };
  layout('width', (v) => typeof v === 'number' && Number.isFinite(v) && v > 0, 'must be > 0 (null = auto width)');
  layout('align', (v) => (TEXT_ALIGNS as readonly unknown[]).includes(v), `must be ${TEXT_ALIGNS.join(', ')}`);
  layout('lineHeight', (v) => typeof v === 'number' && v > 0 && v <= 10, 'must be in (0, 10]');
  layout('paragraphSpacing', (v) => typeof v === 'number' && v >= 0 && Number.isFinite(v), 'must be >= 0');
  if (next.align === 'justify' && next.width === undefined) throw new Error('savig/core: justify needs a wrap width');
  return putAsset(project, next);
}

/** Make a text a dynamic field (`{name}` placeholders show variables), an input field the viewer
 *  types into (`variable`, optional `maxChars`, `restrict` character class), or (null) static. */
export function setTextField(project: Project, id: string, field: TextField | null): Project {
  const a = textAssetOf(project, id);
  const next: TextAsset = { ...a };
  if (field === null) delete next.field;
  else {
    const clean = Object.fromEntries(Object.entries(field).filter(([, v]) => v !== undefined)) as unknown as TextField;
    if (!isTextField(clean)) {
      throw new Error('savig/core: a field is { kind: "dynamic" } or { kind: "input", variable: "name", maxChars?: 1..100000, restrict?: "0-9" }');
    }
    next.field = clean;
  }
  return putAsset(project, next);
}

/** Re-measure every wrapped text's line breaks with the registered font metrics. */
export function bakeTextBreaks(project: Project): Project {
  let changed = false;
  const assets = project.assets.map((a) => {
    if (a.kind !== 'text' || a.width === undefined) return a;
    const b = withMeasuredBreaks(a);
    if (b !== a) changed = true;
    return b;
  });
  return changed ? { ...project, assets } : project;
}
