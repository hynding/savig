import { isTextField, TEXT_ALIGNS, TEXT_MAX_LINE_HEIGHT, TEXT_MAX_STYLES, TEXT_MAX_WIDTH, validTextBreaks } from '@savig/engine';
import type { Project, TextAsset, TextStyleRange } from '@savig/engine';

// Rich text (roadmap 17, spec 2026-12-15-rich-text-design): load-time check of a text asset's
// optional layout and style fields. Malformed values are dropped (never guessed), numbers are
// clamped to the supported ranges, and a text with none of them is returned untouched.
const RICH_KEYS = ['width', 'align', 'lineHeight', 'paragraphSpacing', 'bold', 'italic', 'underline', 'letterSpacing', 'styles', 'breaks', 'field'] as const;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function sanitizeRange(v: unknown, n: number): TextStyleRange | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (!finite(r.start) || !finite(r.end) || !Number.isInteger(r.start) || !Number.isInteger(r.end)) return null;
  const start = clamp(r.start, 0, n);
  const end = clamp(r.end, 0, n);
  if (end <= start) return null;
  const out: TextStyleRange = { start, end };
  if (finite(r.fontSize) && r.fontSize > 0) out.fontSize = clamp(r.fontSize, 0.1, 10000);
  if (typeof r.fontFamily === 'string' && r.fontFamily.length > 0 && r.fontFamily.length <= 256) out.fontFamily = r.fontFamily;
  for (const k of ['bold', 'italic', 'underline'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  if (typeof r.fill === 'string' && r.fill.length > 0 && r.fill.length <= 64) out.fill = r.fill;
  if (finite(r.letterSpacing)) out.letterSpacing = clamp(r.letterSpacing, -1000, 1000);
  return out;
}

export function sanitizeTextAssetRich(a: TextAsset): TextAsset {
  if (!RICH_KEYS.some((k) => k in a)) return a;
  const raw = a as unknown as Record<string, unknown>;
  const out: TextAsset = { ...a };
  for (const k of RICH_KEYS) delete (out as unknown as Record<string, unknown>)[k];
  const n = Array.from(typeof a.content === 'string' ? a.content : '').length;
  if (finite(raw.width) && raw.width > 0) out.width = clamp(raw.width, 1, TEXT_MAX_WIDTH);
  if (typeof raw.align === 'string' && (TEXT_ALIGNS as readonly string[]).includes(raw.align)) out.align = raw.align as TextAsset['align'];
  if (finite(raw.lineHeight) && raw.lineHeight > 0) out.lineHeight = clamp(raw.lineHeight, 0.1, TEXT_MAX_LINE_HEIGHT);
  if (finite(raw.paragraphSpacing)) out.paragraphSpacing = clamp(raw.paragraphSpacing, 0, 10000);
  for (const k of ['bold', 'italic', 'underline'] as const) if (typeof raw[k] === 'boolean') out[k] = raw[k] as boolean;
  if (finite(raw.letterSpacing)) out.letterSpacing = clamp(raw.letterSpacing, -1000, 1000);
  if (Array.isArray(raw.styles)) {
    const styles = raw.styles.slice(0, TEXT_MAX_STYLES).map((r) => sanitizeRange(r, n)).filter((r): r is TextStyleRange => r !== null);
    if (styles.length > 0) out.styles = styles;
  }
  if (out.width !== undefined && validTextBreaks(raw.breaks, n)) out.breaks = (raw.breaks as number[]).slice();
  if (isTextField(raw.field)) out.field = { ...raw.field };
  return out;
}

export function sanitizeRichText(project: Project): Project {
  if (!Array.isArray(project.assets)) return project;
  let changed = false;
  const assets = project.assets.map((a) => {
    if (a.kind !== 'text') return a;
    const next = sanitizeTextAssetRich(a);
    if (next !== a) changed = true;
    return next;
  });
  return changed ? { ...project, assets } : project;
}
