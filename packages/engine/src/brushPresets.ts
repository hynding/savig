// Brush library (roadmap 18, spec 2026-12-16-brush-library-design.md): named Brush tool settings.
// A brush is parameters only (size, smoothing, tapers, pressure and its sensitivity); a stroke
// drawn with it bakes to the same path or filled outline as hand-set options, so nothing about a
// brush is stored in the document.

export interface BrushPreset {
  id: string;
  name: string;
  /** Stroke width in px (1..200). */
  size: number;
  /** 0..1, the Brush tool's Smoothing. */
  smoothing: number;
  /** Taper windows, fractions of the stroke (0..0.5). */
  taperIn: number;
  taperOut: number;
  usePressure: boolean;
  /** How far pen pressure moves the width (0..1): 1 = the full ×0.1..×2 range, 0 = none. Absent = 1. */
  pressureSensitivity?: number;
  /** Built-ins can't be renamed or deleted. */
  builtin?: true;
}

export type BrushSettings = Omit<BrushPreset, 'id' | 'name' | 'builtin'>;

export const BUILTIN_BRUSHES: readonly BrushPreset[] = [
  { id: 'builtin-pen', name: 'Pen', size: 2, smoothing: 0.5, taperIn: 0, taperOut: 0, usePressure: false, builtin: true },
  { id: 'builtin-fineliner', name: 'Fineliner', size: 1, smoothing: 0.7, taperIn: 0.05, taperOut: 0.05, usePressure: false, builtin: true },
  { id: 'builtin-marker', name: 'Marker', size: 10, smoothing: 0.4, taperIn: 0, taperOut: 0, usePressure: false, builtin: true },
  { id: 'builtin-inker', name: 'Inker', size: 4, smoothing: 0.6, taperIn: 0.15, taperOut: 0.25, usePressure: true, pressureSensitivity: 0.6, builtin: true },
  { id: 'builtin-brush', name: 'Soft brush', size: 14, smoothing: 0.5, taperIn: 0.3, taperOut: 0.4, usePressure: true, pressureSensitivity: 1, builtin: true },
  { id: 'builtin-ribbon', name: 'Ribbon', size: 8, smoothing: 0.8, taperIn: 0.5, taperOut: 0.5, usePressure: false, builtin: true },
];

const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function isBrushPreset(v: unknown): v is BrushPreset {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' && o.id.length > 0 && o.id.length <= 100 &&
    typeof o.name === 'string' && o.name.trim().length > 0 && o.name.length <= 60 &&
    num(o.size, 0.1, 200) && num(o.smoothing, 0, 1) && num(o.taperIn, 0, 0.5) && num(o.taperOut, 0, 0.5) &&
    typeof o.usePressure === 'boolean' &&
    (o.pressureSensitivity === undefined || num(o.pressureSensitivity, 0, 1))
  );
}

/** The settings part of a preset (what the Brush tool takes). */
export function brushSettingsOf(p: BrushPreset): BrushSettings {
  return {
    size: p.size,
    smoothing: p.smoothing,
    taperIn: p.taperIn,
    taperOut: p.taperOut,
    usePressure: p.usePressure,
    ...(p.pressureSensitivity !== undefined && p.pressureSensitivity !== 1 ? { pressureSensitivity: p.pressureSensitivity } : {}),
  };
}

/** A built-in or library brush by id or name (any case). */
export function findBrush(idOrName: string, library: readonly BrushPreset[] = []): BrushPreset | undefined {
  const n = idOrName.trim().toLowerCase();
  const all = [...library, ...BUILTIN_BRUSHES];
  return all.find((b) => b.id === idOrName) ?? all.find((b) => b.name.toLowerCase() === n);
}

/** The brush (library first) whose settings equal `s`, if any. */
export function matchingBrush(s: BrushSettings, library: readonly BrushPreset[] = []): BrushPreset | undefined {
  const key = (x: BrushSettings) => JSON.stringify(brushSettingsOf({ id: '', name: '', ...x }));
  const want = key(s);
  return [...library, ...BUILTIN_BRUSHES].find((b) => key(b) === want);
}

/** A share file of brushes ("savig-brushes"). */
export function brushPack(presets: readonly BrushPreset[]): string {
  return JSON.stringify({ format: 'savig-brushes', version: 1, brushes: presets.filter((p) => !p.builtin).map((p) => ({ ...p })) }, null, 2);
}

/** Brushes from a pack (or a bare array); malformed entries are dropped. */
export function readBrushPack(json: string): BrushPreset[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('That file is not a brush pack (not JSON).');
  }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { brushes?: unknown }).brushes) ? (raw as { brushes: unknown[] }).brushes : null;
  if (!list) throw new Error('That file is not a brush pack.');
  return list.filter(isBrushPreset).map((p) => {
    const own = { ...p };
    delete own.builtin;
    return own;
  });
}

/** `incoming` added to `library`: same-name brushes are skipped, clashing ids renamed. */
export function mergeBrushes(library: readonly BrushPreset[], incoming: readonly BrushPreset[], newId: () => string): { brushes: BrushPreset[]; added: number; skipped: number } {
  const out = [...library];
  let added = 0;
  let skipped = 0;
  for (const p of incoming) {
    if (out.some((b) => b.name.toLowerCase() === p.name.toLowerCase()) || BUILTIN_BRUSHES.some((b) => b.name.toLowerCase() === p.name.toLowerCase())) {
      skipped++;
      continue;
    }
    out.push({ ...p, id: out.some((b) => b.id === p.id) ? `brush-${newId()}` : p.id });
    added++;
  }
  return { brushes: out, added, skipped };
}
