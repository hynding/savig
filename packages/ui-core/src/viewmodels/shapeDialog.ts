// Modify › Shape option dialogs (roadmap 19, spec 2026-12-16-modify-shape-design): what each
// dialog asks and how its answers become a store call. Framework-neutral so the Svelte app can
// show the same dialogs.
import type { EditorState } from '@savig/editor-state';
import { DEFAULT_OPTIMIZE_AMOUNT, DEFAULT_SOFTEN, MAX_EXPAND_DISTANCE, MAX_SOFTEN_STEPS, type ShapeModifyOp, type SoftenOptions } from '@savig/engine';

export type ShapeDialogKind = 'optimize' | 'expand' | 'soften';

export interface ShapeDialogField {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  /** Also offer a slider. */
  slider?: boolean;
}

export interface ShapeDialogChoice {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  value: string;
}

export interface ShapeDialogSpec {
  title: string;
  fields: ShapeDialogField[];
  choice?: ShapeDialogChoice;
}

const DIRECTION: ShapeDialogChoice = {
  key: 'direction',
  label: 'Direction',
  options: [
    { value: 'expand', label: 'Expand' },
    { value: 'inset', label: 'Inset' },
  ],
  value: 'expand',
};

export const SHAPE_DIALOGS: Record<ShapeDialogKind, ShapeDialogSpec> = {
  optimize: {
    title: 'Optimize Curves',
    fields: [{ key: 'amount', label: 'Optimization strength', min: 0, max: 100, step: 1, value: DEFAULT_OPTIMIZE_AMOUNT, slider: true }],
  },
  expand: {
    title: 'Expand Fill',
    fields: [{ key: 'distance', label: 'Distance', min: 0, max: MAX_EXPAND_DISTANCE, step: 1, value: 4, unit: 'px' }],
    choice: DIRECTION,
  },
  soften: {
    title: 'Soften Fill Edges',
    fields: [
      { key: 'distance', label: 'Distance', min: 0, max: MAX_EXPAND_DISTANCE, step: 1, value: DEFAULT_SOFTEN.distance, unit: 'px' },
      { key: 'steps', label: 'Number of steps', min: 1, max: MAX_SOFTEN_STEPS, step: 1, value: DEFAULT_SOFTEN.steps },
    ],
    choice: DIRECTION,
  },
};

export type ShapeDialogValues = Record<string, number>;

/** Each field's value, clamped to its range (a blank field takes its default). */
export function shapeDialogValues(kind: ShapeDialogKind, values: ShapeDialogValues): ShapeDialogValues {
  const out: ShapeDialogValues = {};
  for (const f of SHAPE_DIALOGS[kind].fields) {
    const v = values[f.key];
    out[f.key] = typeof v === 'number' && Number.isFinite(v) ? Math.max(f.min, Math.min(f.max, v)) : f.value;
  }
  return out;
}

/** The operation an Optimize or Expand dialog asks for. */
export function shapeDialogOp(kind: 'optimize' | 'expand', values: ShapeDialogValues, choice?: string): ShapeModifyOp {
  const v = shapeDialogValues(kind, values);
  if (kind === 'optimize') return { kind: 'optimize', amount: v.amount };
  return { kind: 'expand', distance: choice === 'inset' ? -v.distance : v.distance };
}

/** The options a Soften Fill Edges dialog asks for. */
export function softenDialogOptions(values: ShapeDialogValues, choice?: string): SoftenOptions {
  const v = shapeDialogValues('soften', values);
  return { distance: v.distance, steps: Math.round(v.steps), direction: choice === 'inset' ? 'inset' : 'expand' };
}

/** Apply a dialog's answers to the selection; returns how many shapes changed. */
export function applyShapeDialog(state: EditorState, kind: ShapeDialogKind, values: ShapeDialogValues, choice?: string): number {
  if (kind === 'soften') return state.softenFillEdges(softenDialogOptions(values, choice));
  return state.modifyShape(shapeDialogOp(kind, values, choice));
}
