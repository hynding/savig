// Accessible published HTML (roadmap 19, spec 2026-12-16-accessible-html-design): which objects a
// screen reader or the keyboard reaches, with what name, in what order. Shared by the runtime
// (which applies it to the page) and validate (which warns about unnamed buttons). Pure.
import { buttonInstanceIds } from './button';
import { projectScenes } from './scenes';
import type { ObjectAccessibility, Project, SceneObject } from './types';

export interface AccessibleTarget {
  objectId: string;
  role: 'button' | 'img' | 'hidden';
  name?: string;
  description?: string;
  /** DOM tabindex: 0 = in drawing order, n > 0 = explicit order; absent = not focusable. */
  tabIndex?: number;
}

/** True when clicking the object does something in the player: a button symbol instance, or an
 *  object with a click / pointer behavior. */
export function isClickable(obj: SceneObject, buttons: Set<string>): boolean {
  if (buttons.has(obj.id)) return true;
  return (obj.behaviors ?? []).some((b) => b.event === 'click' || b.event === 'pointerdown' || b.event === 'pointerup');
}

/** The cleaned accessibility fields (empty strings and bad numbers dropped), or null. */
export function cleanAccessibility(a: ObjectAccessibility | undefined): ObjectAccessibility | null {
  if (!a) return null;
  const out: ObjectAccessibility = {};
  if (typeof a.name === 'string' && a.name.trim()) out.name = a.name.trim();
  if (typeof a.description === 'string' && a.description.trim()) out.description = a.description.trim();
  if (typeof a.tabIndex === 'number' && Number.isInteger(a.tabIndex) && a.tabIndex >= 1 && a.tabIndex <= 9999) out.tabIndex = a.tabIndex;
  if (a.hidden === true) out.hidden = true;
  return Object.keys(out).length ? out : null;
}

/** Every top-level object (root or scene timeline) the published page labels, in drawing order.
 *  Clickable objects become buttons (named from `a11y.name`, else the object's name); other
 *  objects only when they carry accessibility fields. */
export function accessibleTargets(project: Project): AccessibleTarget[] {
  const buttons = buttonInstanceIds(project);
  const out: AccessibleTarget[] = [];
  for (const scene of projectScenes(project)) {
    for (const o of scene.objects) {
      const a = cleanAccessibility(o.a11y);
      const clickable = isClickable(o, buttons);
      if (!a && !clickable) continue;
      if (a?.hidden && !clickable) {
        out.push({ objectId: o.id, role: 'hidden' });
        continue;
      }
      const name = a?.name ?? (clickable ? o.name || 'Button' : undefined);
      const t: AccessibleTarget = { objectId: o.id, role: clickable ? 'button' : 'img' };
      if (name) t.name = name;
      if (a?.description) t.description = a.description;
      if (a?.tabIndex) t.tabIndex = a.tabIndex;
      else if (clickable) t.tabIndex = 0;
      if (t.role === 'img' && !t.name && !t.description && t.tabIndex === undefined) continue;
      out.push(t);
    }
  }
  return out;
}

/** Buttons a screen reader can only call by a fallback name (validate's `unnamed-button`). */
export function unnamedButtons(project: Project): SceneObject[] {
  const buttons = buttonInstanceIds(project);
  return projectScenes(project).flatMap((s) => s.objects.filter((o) => isClickable(o, buttons) && !cleanAccessibility(o.a11y)?.name && !o.a11y?.hidden));
}
