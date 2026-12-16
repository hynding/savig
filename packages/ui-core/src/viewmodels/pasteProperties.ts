// Paste Properties (roadmap 19, spec 2026-12-16-paste-motion-design): which parts of the copied
// motion clip to paste. Framework-neutral so every UI shows the same choices.
import { MOTION_PARTS, clipHasPart, type MotionPart } from '@savig/engine';
import type { EditorState } from '@savig/editor-state';

export const MOTION_PART_LABELS: Record<MotionPart, string> = {
  position: 'Position',
  scale: 'Scale',
  rotation: 'Rotation',
  opacity: 'Opacity',
  filters: 'Filters',
  blend: 'Blend mode',
  eases: 'Eases',
};

export interface PastePropertiesOption {
  part: MotionPart;
  label: string;
  /** The clip carries something for it (keys, filters, eases). Unchecked by default when not. */
  available: boolean;
}

/** The dialog's rows for the current motion clipboard (empty when nothing was copied). */
export function pastePropertiesOptions(s: Pick<EditorState, 'motionClipboard'>): PastePropertiesOption[] {
  const clip = s.motionClipboard;
  if (!clip) return [];
  return MOTION_PARTS.map((part) => ({ part, label: MOTION_PART_LABELS[part], available: part === 'blend' ? !!clip.blendMode : clipHasPart(clip, part) }));
}

/** Paste the chosen parts. Static values come along, so a pose with no keys still pastes. */
export function applyPasteProperties(s: Pick<EditorState, 'pasteMotion'>, parts: readonly MotionPart[]): number {
  return s.pasteMotion({ parts, staticValues: true });
}
