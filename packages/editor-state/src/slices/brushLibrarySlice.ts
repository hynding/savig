// Brush library (roadmap 18, spec 2026-12-16-brush-library-design): pick a built-in or saved
// brush for the Brush tool, save the current options as a brush, share brushes as a pack. The
// library is personal (browser storage, like filter presets), outside the project and undo.
import { brushPack, brushSettingsOf, findBrush, mergeBrushes, newId, readBrushPack } from '@savig/engine';
import type { BrushPreset } from '@savig/engine';
import type { SliceCreator } from '../store-internals';

type BrushLibraryKeys =
  | 'setBrushPressureSensitivity'
  | 'pickBrush'
  | 'saveBrush'
  | 'deleteBrush'
  | 'setBrushLibrary'
  | 'importBrushPack'
  | 'brushPackJson';

export const createBrushLibrarySlice: SliceCreator<BrushLibraryKeys> = (set, get) => ({
  setBrushPressureSensitivity(n) {
    if (Number.isFinite(n)) set({ brushPressureSensitivity: Math.min(1, Math.max(0, n)) });
  },
  pickBrush(idOrName) {
    const b = findBrush(idOrName, get().brushLibrary);
    if (!b) return false;
    const st = brushSettingsOf(b);
    set({
      brushSize: st.size,
      brushSmoothing: st.smoothing,
      brushTaperIn: st.taperIn,
      brushTaperOut: st.taperOut,
      brushUsePressure: st.usePressure,
      brushPressureSensitivity: st.pressureSensitivity ?? 1,
    });
    return true;
  },
  saveBrush(name) {
    const s = get();
    const clean = name.trim().slice(0, 60);
    if (!clean) return null;
    const settings: Omit<BrushPreset, 'id' | 'name'> = {
      size: s.brushSize,
      smoothing: s.brushSmoothing,
      taperIn: s.brushTaperIn,
      taperOut: s.brushTaperOut,
      usePressure: s.brushUsePressure,
      ...(s.brushPressureSensitivity !== 1 ? { pressureSensitivity: s.brushPressureSensitivity } : {}),
    };
    const existing = s.brushLibrary.find((b) => b.name.toLowerCase() === clean.toLowerCase());
    const id = existing?.id ?? `brush-${newId()}`;
    const brush: BrushPreset = { id, name: clean, ...settings };
    set({ brushLibrary: existing ? s.brushLibrary.map((b) => (b === existing ? brush : b)) : [...s.brushLibrary, brush] });
    return id;
  },
  deleteBrush(id) {
    const lib = get().brushLibrary;
    if (lib.some((b) => b.id === id)) set({ brushLibrary: lib.filter((b) => b.id !== id) });
  },
  setBrushLibrary(brushes) {
    set({ brushLibrary: [...brushes] });
  },
  importBrushPack(json) {
    const { brushes, added, skipped } = mergeBrushes(get().brushLibrary, readBrushPack(json), newId);
    if (added) set({ brushLibrary: brushes });
    return { added, skipped };
  },
  brushPackJson() {
    return brushPack(get().brushLibrary);
  },
});
