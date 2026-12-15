// Outline panel (roadmap 17 slice 6, spec 2026-12-15-outline-design): whether it is open, its
// filter text and the kinds it hides. A view preference: survives newProject.
import type { SliceCreator } from '../store-internals';

type OutlineKeys = 'toggleOutlinePanel' | 'setOutlineFilter' | 'toggleOutlineCategory';

export const createOutlineSlice: SliceCreator<OutlineKeys> = (set, get) => ({
  toggleOutlinePanel(open) {
    const o = get().outline;
    set({ outline: { ...o, open: open ?? !o.open } });
  },
  setOutlineFilter(filter) {
    set({ outline: { ...get().outline, filter } });
  },
  toggleOutlineCategory(category) {
    const o = get().outline;
    const hidden = o.hidden.includes(category) ? o.hidden.filter((c) => c !== category) : [...o.hidden, category];
    set({ outline: { ...o, hidden } });
  },
});
