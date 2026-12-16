// Accessibility for published HTML (roadmap 19, spec 2026-12-16-accessible-html-design): the
// Inspector's Accessibility section for a top-level object in the main timeline (or a scene).
import { buttonInstanceIds, isClickable } from '@savig/engine';
import { selectActiveAssetId, selectActiveObjects, type EditorState } from '@savig/editor-state';

export interface AccessibilityVM {
  name: string;
  description: string;
  /** Explicit keyboard order, or null for automatic. */
  tabIndex: number | null;
  hidden: boolean;
  /** Clicking it does something in the player (a button or a click behavior). */
  clickable: boolean;
  /** What a screen reader calls a clickable object that has no name of its own. */
  fallbackName: string;
}

export function accessibilityVM(s: EditorState, objectId: string): AccessibilityVM | null {
  if (selectActiveAssetId(s) != null) return null; // only top-level objects reach the page
  const obj = selectActiveObjects(s).find((o) => o.id === objectId);
  if (!obj || obj.parentId) return null;
  const a = obj.a11y ?? {};
  return {
    name: a.name ?? '',
    description: a.description ?? '',
    tabIndex: a.tabIndex ?? null,
    hidden: a.hidden === true,
    clickable: isClickable(obj, buttonInstanceIds(s.history.present)),
    fallbackName: obj.name || 'Button',
  };
}
