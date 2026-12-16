// Modify › Shape option dialogs (roadmap 19, spec 2026-12-16-modify-shape-design): what each
// dialog asks and how its answer becomes a `modifyShape` call. Framework-neutral so the Svelte app
// can show the same dialogs.
import type { EditorState } from '@savig/editor-state';
import { DEFAULT_OPTIMIZE_AMOUNT, MAX_EXPAND_DISTANCE, type ShapeModifyOp } from '@savig/engine';

export type ShapeDialogKind = 'optimize' | 'expand';

export interface ShapeDialogField {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
}

export interface ShapeDialogChoice {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  value: string;
}

export interface ShapeDialogSpec {
  title: string;
  field: ShapeDialogField;
  choice?: ShapeDialogChoice;
}

export const SHAPE_DIALOGS: Record<ShapeDialogKind, ShapeDialogSpec> = {
  optimize: {
    title: 'Optimize Curves',
    field: { key: 'amount', label: 'Optimization strength', min: 0, max: 100, step: 1, value: DEFAULT_OPTIMIZE_AMOUNT },
  },
  expand: {
    title: 'Expand Fill',
    field: { key: 'distance', label: 'Distance', min: 0, max: MAX_EXPAND_DISTANCE, step: 1, value: 4, unit: 'px' },
    choice: {
      key: 'direction',
      label: 'Direction',
      options: [
        { value: 'expand', label: 'Expand' },
        { value: 'inset', label: 'Inset' },
      ],
      value: 'expand',
    },
  },
};

/** The operation a dialog's answer asks for. Out-of-range numbers are clamped. */
export function shapeDialogOp(kind: ShapeDialogKind, value: number, choice?: string): ShapeModifyOp {
  const { field } = SHAPE_DIALOGS[kind];
  const v = Number.isFinite(value) ? Math.max(field.min, Math.min(field.max, value)) : field.value;
  if (kind === 'optimize') return { kind: 'optimize', amount: v };
  return { kind: 'expand', distance: choice === 'inset' ? -v : v };
}

/** Apply a dialog's answer to the selection; returns how many shapes changed. */
export function applyShapeDialog(state: EditorState, kind: ShapeDialogKind, value: number, choice?: string): number {
  return state.modifyShape(shapeDialogOp(kind, value, choice));
}
