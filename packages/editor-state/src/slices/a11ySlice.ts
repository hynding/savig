// Accessibility for published HTML (roadmap 19, spec 2026-12-16-accessible-html-design). One
// undo step per edit; empty values clear a field, and an empty record drops `a11y`.
import { cleanAccessibility, type ObjectAccessibility } from '@savig/engine';
import { type SliceCreator } from '../store-internals';
import { selectActiveObjects } from '../selectors';

export const createA11ySlice: SliceCreator<'setAccessibility'> = (_set, get) => ({
  setAccessibility(patch, ids) {
    const s = get();
    const targets = new Set(ids ?? s.selectedObjectIds);
    let changed = false;
    const next = selectActiveObjects(s).map((o) => {
      if (!targets.has(o.id)) return o;
      const merged: ObjectAccessibility = { ...o.a11y };
      for (const k of ['name', 'description', 'tabIndex', 'hidden'] as const) {
        if (!(k in patch)) continue;
        const v = patch[k];
        if (v === null || v === undefined || v === '' || v === false) delete merged[k];
        else (merged as Record<string, unknown>)[k] = v;
      }
      const cleaned = cleanAccessibility(merged);
      if (JSON.stringify(cleaned ?? null) === JSON.stringify(o.a11y ?? null)) return o;
      changed = true;
      const out = { ...o };
      if (cleaned) out.a11y = cleaned;
      else delete out.a11y;
      return out;
    });
    if (changed) get().commitActiveScene(next);
  },
});
