// Accessible published HTML for agents (roadmap 19, spec 2026-12-16-accessible-html-design): the
// same `SceneObject.a11y` the editor's Accessibility section writes. Fail loud on bad values.
import { cleanAccessibility, type ObjectAccessibility, type Project } from '@savig/engine';

/** A value sets the field, null clears it, absent leaves it. */
export interface AccessibilityPatch {
  name?: string | null;
  description?: string | null;
  tabIndex?: number | null;
  hidden?: boolean | null;
}

/** Set accessibility fields on top-level objects (root or scene timeline, via `withScene`). */
export function setAccessibility(project: Project, ids: readonly string[], patch: AccessibilityPatch): Project {
  if (typeof patch.tabIndex === 'number' && !(Number.isInteger(patch.tabIndex) && patch.tabIndex >= 1 && patch.tabIndex <= 9999)) {
    throw new Error(`savig/core: tabIndex must be a whole number 1-9999 (got ${patch.tabIndex})`);
  }
  const want = new Set(ids);
  for (const id of want) {
    const o = project.objects.find((x) => x.id === id);
    if (!o) throw new Error(`savig/core: no object "${id}"`);
    if (o.parentId) throw new Error(`savig/core: "${id}" is inside a group; accessibility applies to top-level objects`);
  }
  return {
    ...project,
    objects: project.objects.map((o) => {
      if (!want.has(o.id)) return o;
      const merged: ObjectAccessibility = { ...o.a11y };
      for (const k of ['name', 'description', 'tabIndex', 'hidden'] as const) {
        if (!(k in patch)) continue;
        const v = patch[k];
        if (v === null || v === undefined || v === '' || v === false) delete merged[k];
        else (merged as Record<string, unknown>)[k] = v;
      }
      const cleaned = cleanAccessibility(merged);
      const out = { ...o };
      if (cleaned) out.a11y = cleaned;
      else delete out.a11y;
      return out;
    }),
  };
}
