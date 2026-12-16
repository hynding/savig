// Brush library (roadmap 18, spec 2026-12-16-brush-library-design): the user's own brushes, kept
// in this browser's localStorage beside the filter presets so they show up in every project.
// Best-effort: missing, full or blocked storage degrades to an empty / unsaved library.
import { isBrushPreset, type BrushPreset } from '@savig/engine';

export const BRUSH_LIBRARY_KEY = 'savig-brushes';

export interface BrushLibraryStore {
  load(): BrushPreset[];
  /** False when the browser refused the write. */
  save(brushes: readonly BrushPreset[]): boolean;
}

/** Well-formed brushes from stored JSON, first of each id kept; built-in flags dropped. */
export function parseBrushLibrary(text: string | null): BrushPreset[] {
  if (!text) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { brushes?: unknown }).brushes) ? (raw as { brushes: unknown[] }).brushes : [];
  const seen = new Set<string>();
  const out: BrushPreset[] = [];
  for (const b of list) {
    if (!isBrushPreset(b) || seen.has(b.id)) continue;
    seen.add(b.id);
    const own: BrushPreset = { ...b };
    delete own.builtin;
    out.push(own);
  }
  return out;
}

export function createBrushLibraryStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
): BrushLibraryStore {
  return {
    load() {
      try {
        return parseBrushLibrary(storage?.getItem(BRUSH_LIBRARY_KEY) ?? null);
      } catch {
        return [];
      }
    },
    save(brushes) {
      try {
        if (!storage) return false;
        storage.setItem(BRUSH_LIBRARY_KEY, JSON.stringify({ version: 1, brushes }));
        return true;
      } catch {
        return false;
      }
    },
  };
}
