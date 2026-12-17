// History panel labels (roadmap 13): every undo step carries a short human name ("Move",
// "Fill color", "Spray"), shown by the History panel.
//
// Labels are derived instead of threaded through every commit() call. Each store action is
// wrapped so it pushes its name while it runs; commit() reads the OUTERMOST name, so an
// action that calls other actions is labeled by what the user actually did. A command run
// from the menu, palette or a shortcut wraps itself in its title (withHistoryLabel), which
// wins over the action name because it is outermost.

/** How to redo an undo step on another selection (roadmap 17 saved commands): run a palette
 *  command again, or call a store action with the same (JSON) arguments. */
export type ReplayStep = { command: string } | { action: string; args: unknown[] };

interface Frame {
  label: string;
  /** Computed on first commit only (most action calls never commit). */
  step: ReplayStep | null | (() => ReplayStep | null);
}
const stack: Frame[] = [];

/** The fallback label for a commit with no named action around it. */
export const DEFAULT_HISTORY_LABEL = 'Edit';

/** Run `fn` with `label` as the history label of any commit it makes (outermost label wins). */
export function withHistoryLabel<T>(label: string, fn: () => T, step: Frame['step'] = null): T {
  stack.push({ label, step });
  try {
    return fn();
  } finally {
    stack.pop();
  }
}

/** The label the next commit gets: the outermost running action or command. */
export function currentHistoryLabel(): string {
  return stack[0]?.label ?? DEFAULT_HISTORY_LABEL;
}

/** How the next commit could be replayed: the outermost command or action, if replayable. */
export function currentHistoryStep(): ReplayStep | null {
  const f = stack[0];
  if (!f) return null;
  if (typeof f.step === 'function') f.step = f.step();
  return f.step;
}

// Replay steps ride beside the undo history, keyed by the project each step produced (history
// snapshots are distinct objects), so undo/redo/jump need no bookkeeping.
const steps = new WeakMap<object, ReplayStep>();

export function recordHistoryStep(project: object, step: ReplayStep | null): void {
  if (step) steps.set(project, step);
  else steps.delete(project);
}

/** The replay step that produced this history snapshot, if any. */
export function historyStepOf(project: object): ReplayStep | undefined {
  return steps.get(project);
}

// Actions that replace the whole document or move through history: never replayable.
const NOT_REPLAYABLE = new Set([
  'commit', 'commitActiveScene', 'applyExternalEdit', 'jumpToHistory', 'undo', 'redo', 'setProject', 'newProject',
  'openProject', 'loadProject', 'squashHistorySince', 'runReplaySteps',
]);
const MAX_REPLAY_ARGS = 64 * 1024;

/** Whether a saved step may call store action `name` (own state functions only, never the
 *  whole-document ones). */
export function isReplayableAction(state: object, name: string): boolean {
  return !NOT_REPLAYABLE.has(name) && Object.prototype.hasOwnProperty.call(state, name) && typeof (state as Record<string, unknown>)[name] === 'function';
}

/** A store action call as a replay step, when its arguments survive JSON. */
export function actionStep(name: string, args: readonly unknown[]): ReplayStep | null {
  if (NOT_REPLAYABLE.has(name)) return null;
  try {
    const json = JSON.stringify(args);
    if (json === undefined || json.length > MAX_REPLAY_ARGS) return null;
    const back = JSON.parse(json) as unknown[];
    // Functions, typed arrays and class instances do not survive: refuse rather than replay wrong.
    if (back.length !== args.length || !sameShape(args, back)) return null;
    return { action: name, args: back };
  } catch {
    return null;
  }
}

function sameShape(a: unknown, b: unknown): boolean {
  if (a === undefined || typeof a === 'function') return false;
  if (typeof a === 'number' && !Number.isFinite(a)) return false;
  if (a === null || typeof a !== 'object') return a === b;
  if (ArrayBuffer.isView(a) || a instanceof Map || a instanceof Set || a instanceof Date) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameShape(x, (b as unknown[])[i]));
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const bo = b as Record<string, unknown>;
  return !!b && typeof b === 'object' && ka.length === Object.keys(bo).length && ka.every((k) => sameShape((a as Record<string, unknown>)[k], bo[k]));
}

/** Name a transform edit by the fields it touches: only x/y is a Move, only rotation a Rotate... */
export function transformLabel(keys: readonly string[]): string {
  const kinds = new Set(
    keys.map((k) =>
      k === 'x' || k === 'y' ? 'Move'
      : k === 'rotation' ? 'Rotate'
      : k === 'scaleX' || k === 'scaleY' ? 'Scale'
      : k === 'skewX' || k === 'skewY' ? 'Skew'
      : k === 'opacity' ? 'Opacity'
      : 'Transform',
    ),
  );
  return kinds.size === 1 ? [...kinds][0]! : 'Transform';
}

const keysOf = (v: unknown): string[] => (v && typeof v === 'object' ? Object.keys(v).filter((k) => k !== 'id') : []);
const colorLabel = (p: unknown) => (p === 'stroke' ? 'Stroke color' : 'Fill color');

// Hand-picked names where the humanized action name reads badly, keyed by store action name.
// A function gets the action's arguments, for labels that depend on what was edited.
const ACTION_LABELS: Record<string, string | ((...args: unknown[]) => string)> = {
  commit: DEFAULT_HISTORY_LABEL,
  commitActiveScene: DEFAULT_HISTORY_LABEL,
  // The bridge names the step itself (withHistoryLabel), and the outermost label wins.
  applyExternalEdit: (_next, label) => (typeof label === 'string' ? label : DEFAULT_HISTORY_LABEL),
  addAsset: 'Import',
  addObject: 'Add object',
  setProperty: (prop) => transformLabel([String(prop)]),
  setProperties: (updates) => transformLabel(keysOf(updates)),
  setGroupTransform: (_id, partial) => transformLabel(keysOf(partial)),
  setObjectsTransforms: (updates) =>
    transformLabel(Array.isArray(updates) ? updates.flatMap((u) => keysOf(u)) : []),
  nudgeSelected: 'Nudge',
  setVectorColor: (prop) => colorLabel(prop),
  setVectorStyle: 'Style',
  setVectorGradient: 'Gradient',
  setPathData: 'Edit path',
  setRingPathData: 'Edit path',
  setTextAssetFields: 'Edit text',
  deleteSelectedObject: 'Delete',
  duplicateSelected: 'Duplicate',
  groupSelected: 'Group',
  ungroupSelected: 'Ungroup',
  setObjectFollow: (_id, target) => (target ? 'Set parent' : 'Clear parent'),
  decoFill: 'Deco fill',
  addBrushStrokes: 'Brush',
  booleanOp: (op) => (typeof op === 'string' ? humanizeWords(op) : 'Combine shapes'),
  paintBucketAt: 'Paint bucket',
  eraseAlong: 'Erase',
  lassoSelect: 'Lasso',
  sprayStroke: 'Spray',
  applyLipSync: 'Lip sync',
  addVectorShape: (type) => (typeof type === 'string' ? `Draw ${type}` : 'Draw shape'),
  addVectorPath: 'Draw path',
  addVectorOutline: 'Draw brush stroke',
  addPencilStroke: 'Draw pencil stroke',
  breakApartSelected: 'Break apart',
  distributeSelectedToLayers: 'Distribute to layers',
  addTextObject: 'Add text',
  placeSymbolInstance: 'Place symbol',
  placeSymbolInstanceAt: 'Place symbol',
  importSymbol: 'Import Lottie',
  moveObjectToTarget: 'Reorder layers',
  reorderSelected: 'Arrange',
  copyStyle: 'Copy style',
  pasteStyle: 'Paste style',
  applyStyleFrom: 'Eyedropper',
  insertScalarKeyframe: 'Insert keyframe',
  moveScalarKeyframe: 'Move keyframe',
  setScalarSegmentEasing: 'Easing',
  poseBoneTip: 'Pose bones',
  setCameraPose: 'Camera',
  importImageSequence: 'Import image sequence',
  setSymbolTimeRemap: 'Time remap',
  toggleSymbolTimeRemap: 'Time remap',
  setSymbolScale9: '9-slice scaling',
  setAudioClipSound: 'Sound settings',
  modifyShape: 'Modify shape',
  softenFillEdges: 'Soften fill edges',
  inkBottleAt: 'Ink bottle',
  pasteMotion: 'Paste motion',
  setAccessibility: 'Accessibility',
  importCaptions: 'Import captions',
  removeCaptionTrack: 'Remove captions',
  setDefaultCaptionTrack: 'Default captions',
  setButtonSound: 'Button sound',
};

function humanizeWords(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/\s+/)
    // "Delete selected keyframe" reads better as "Delete keyframe"; the History panel is
    // always about the selection anyway.
    .filter((w) => w && w !== 'selected')
    .join(' ');
  return words ? words[0]!.toUpperCase() + words.slice(1) : DEFAULT_HISTORY_LABEL;
}

/** The history label for store action `name` called with `args`: "duplicateSelected" -> "Duplicate". */
export function humanizeAction(name: string, args: readonly unknown[] = []): string {
  const fixed = ACTION_LABELS[name];
  if (typeof fixed === 'string') return fixed;
  if (fixed) {
    try {
      return fixed(...args);
    } catch {
      return humanizeWords(name);
    }
  }
  return humanizeWords(name);
}

/** Wrap every function property of a freshly built store state so commits know their action. */
export function labelActions<S extends object>(state: S): S {
  const out = { ...state } as Record<string, unknown>;
  for (const [key, value] of Object.entries(out)) {
    if (typeof value !== 'function') continue;
    const fn = value as (...args: unknown[]) => unknown;
    out[key] = function labeled(this: unknown, ...args: unknown[]) {
      // Only the outermost action names the step, so skip the work for nested calls.
      if (stack.length > 0) return fn.apply(this, args);
      return withHistoryLabel(humanizeAction(key, args), () => fn.apply(this, args), () => actionStep(key, args));
    };
  }
  return out as S;
}
