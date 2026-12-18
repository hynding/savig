// Shared store internals: state types, constants, and pure helpers used across the
// store slices (see ./slices/*). Extracted from store.ts so each slice can import the
// helpers without a circular dependency on the composed store. No behavior change.
import type { StoreApi } from 'zustand';
import {
  createKeyframe,
  snapToFrame,
  upsertKeyframe,
  sampleObject,
  PRIMITIVE_PROPERTIES,
  wiggleAt,
} from '@savig/engine';
import { isBone, isLockedInTree } from '@savig/engine';
import type { ReplayStep } from './historyLabels';
import type { PanelId, SavedWorkspace, SidePanelId, WorkspaceColumn, WorkspaceLayout } from './workspace';
import type { SwatchPaint, SwatchPatch, TracedRegion, BlendMode, ButtonState, KeyBlock, CameraAxis, CameraPose, Warp, WidthStop, VoicedViseme, Scale9Grid, PencilMode, FindKind, OutlineCategory, GradientStop, FilterPreset, HtmlPublishSettings, CubicBezierEasing, BrushPreset, BitmapFill, WandFill, WeightPaintMode, ShapeModifyOp, SoftenOptions, SymmetryMode, DecoKind, DecoGridOptions, DecoVineOptions, StrokeBrush } from '@savig/engine';
import type {
  AnimatableProperty,
  BoneSpec,
  PathPoint,
  Asset,
  AudioFilter,
  SoundSync,
  Behavior,
  BoolOp,
  PrimitiveSpec,
  Easing,
  ShapeHint,
  Gradient,
  History,
  MorphMode,
  ColorProperty,
  PathData,
  Project,
  RepeatSpec,
  ReorderOp,
  RotationMode,
  SceneObject,
  SymbolTiming,
  SymbolAsset,
  DataAsset,
  PropertyDriver,
  Transition,
  Keyframe,
  ColorKeyframe,
  GradientKeyframe,
  ShapeKeyframe,
  TextAsset,
  TextSpanStyle,
  TrimProperty,
  FilterKind,
  VectorAsset,
  VectorShapeType,
  VectorStyle,
  ModifierTarget,
  AudioAsset,
  ImageAsset,
  TextAnimator,
  PropertyModifier,
  MotionPreset,
  MotionClip,
  MotionPart,
  PresetPack,
} from '@savig/engine';
import { objectAABB, isSymbolInstance, type AABB, type TextOutlineRegion } from '@savig/interaction';
import { type AlignEdge, type DistributeAxis, type AlignItem } from '@savig/interaction';
import { selectActiveObjects, selectActiveSymbolAsset } from './selectors';

/** Tolerance for matching a keyframe by time (times are frame-snapped on creation). */
export const KF_EPS = 1e-6;
/** Timeline zoom range and the ladder the +/− buttons step along (multipliers on 100 px/s). At
 *  30 fps, 100% gives ~3 px frame cells; 800% gives ~27 px, wide enough to click and drag. */
export const TIMELINE_ZOOM_MIN = 0.25;
export const TIMELINE_ZOOM_MAX = 16;
export const TIMELINE_ZOOM_STEPS: readonly number[] = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
export const DUP_OFFSET = 10;

export type Theme = 'dark' | 'light';

/** The two-axis active-scene scope: the selected SCENE (multi-scene) and the entered SYMBOL
 *  (slice 47). Symbol wins when set; else the scene base governs the root objects[]. */
/** A keyboard shortcut as stored in preferences (the shape of ui-core's KeyChord). */
export interface StoredChord {
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}

/** A saved command (roadmap 17): a name and the steps it replays. */
export interface SavedCommand {
  id: string;
  name: string;
  steps: ReplayStep[];
}

/** The Find panel's query: an engine FindQuery minus the scene (scope picks it). */
export interface FindPanelQuery {
  kind: FindKind;
  find: string;
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  tolerance: number;
  scope: 'scene' | 'all';
}

export interface FindState {
  open: boolean;
  query: FindPanelQuery;
  replacement: string;
  /** The hit Find Next last went to. */
  current: string | null;
  /** Bumped by Mod+F so the panel focuses its field even when already open. */
  focusRequest: number;
}

export const DEFAULT_FIND_STATE: FindState = {
  open: false,
  query: { kind: 'text', find: '', matchCase: false, wholeWord: false, regex: false, tolerance: 0, scope: 'all' },
  replacement: '',
  current: null,
  focusRequest: 0,
};

export interface SceneScope {
  sceneId: string | null;
  assetId: string | null;
}

export type ToolMode =
  | 'select' | 'pen' | 'node' | 'rect' | 'ellipse' | 'motion'
  | 'polygon' | 'star' | 'line' | 'brush' | 'eyedropper' | 'scissors' | 'text' | 'bone' | 'bucket' | 'inkBottle' | 'eraser' | 'width' | 'lasso' | 'camera' | 'rotate3d'
  | 'spray' | 'pencil' | 'rotateView' | 'timeScrub';

/** Spray brush options (roadmap 12). `symbolId` null = spray plain dots of `dotSize` in `color`. */
export interface SprayOptions {
  symbolId: string | null;
  radius: number;
  density: number;
  scaleMin: number;
  scaleMax: number;
  /** Random rotation range in degrees (0..360). */
  rotation: number;
  dotSize: number;
  color: string;
}

export const DEFAULT_SPRAY_OPTIONS: SprayOptions = {
  symbolId: null, radius: 40, density: 5, scaleMin: 0.6, scaleMax: 1.2, rotation: 360, dotSize: 8, color: '#336699',
};

/** A camera axis keyframe (spec 2026-11-18-camera-tool). */
export interface CameraKeyframeRef {
  axis: CameraAxis;
  time: number;
}

export interface KeyframeRef {
  objectId: string;
  property: AnimatableProperty;
  time: number;
}

export interface ShapeKeyframeRef {
  objectId: string;
  time: number;
}

export interface ColorKeyframeRef {
  objectId: string;
  property: ColorProperty;
  time: number;
}

export interface GradientKeyframeRef {
  objectId: string;
  property: ColorProperty;
  time: number;
}

export interface DashKeyframeRef {
  objectId: string;
  time: number;
}

/** A selected trim-path keyframe (start/end/offset track). */
export interface TrimKeyframeRef {
  objectId: string;
  prop: TrimProperty;
  time: number;
}

export interface ProgressKeyframeRef {
  objectId: string;
  time: number;
}

/** A selected symbol time-remap keyframe (47c keyframed). */
export interface RemapKeyframeRef {
  objectId: string;
  time: number;
}

/** A selected filter-param keyframe (filters spec 2026-11-13): `key` = `${filterId}.${param}`. */
export interface FilterKeyframeRef {
  objectId: string;
  key: string;
  time: number;
}

/** A snapshot of the selected keyframe for the keyframe clipboard (Slice 24). */
export type KeyframeClip =
  | { kind: 'scalar'; objectId: string; property: AnimatableProperty; keyframe: Keyframe }
  | { kind: 'dash'; objectId: string; keyframe: Keyframe }
  | { kind: 'trim'; objectId: string; prop: TrimProperty; keyframe: Keyframe }
  | { kind: 'progress'; objectId: string; keyframe: Keyframe }
  | { kind: 'remap'; objectId: string; keyframe: Keyframe }
  | { kind: 'color'; objectId: string; property: ColorProperty; keyframe: ColorKeyframe }
  | { kind: 'gradient'; objectId: string; property: ColorProperty; keyframe: GradientKeyframe }
  | { kind: 'shape'; objectId: string; keyframe: ShapeKeyframe }
  | { kind: 'filter'; objectId: string; key: string; keyframe: Keyframe };

/** A key range across objects (spec 2026-11-19-key-selection): every key of every channel of
 *  `objectIds` whose time lies in [start, end] is selected. */
export interface KeySelection {
  objectIds: string[];
  start: number;
  end: number;
}

/** Copied key range: each object's keys relative to the range start, and the range length. */
export interface KeysClip {
  blocks: Record<string, KeyBlock>;
  span: number;
}

export interface Toast {
  id: string;
  kind: 'error' | 'info';
  message: string;
  /** One optional button on the toast, e.g. "Show in Finder" after a desktop export. */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

/** Where the open document lives (Roadmap 14 slice 3). */
export interface DocumentFile {
  /** File name with extension, e.g. 'Film.savig'. */
  name: string;
  /** Absolute path, where the platform knows it (desktop). */
  path?: string;
  /** The file format the file was in when opened or saved, and the Savig version that wrote it
   *  (spec 2026-12-12-semver-versioning), where known. Shown in About. */
  format?: string;
  savedWith?: string;
  /** Set when opening upgraded the file across a major format (from this format): the first
   *  in-place save keeps a copy of the old file (desktop), then the field goes. */
  upgradedFrom?: string;
}

/** A document's own state while its tab is in the background. */
export type DocumentSnapshot = Pick<EditorState, (typeof DOCUMENT_KEYS)[number]>;
export interface DocumentTab {
  id: string;
  /** Absent on the active tab, whose state is the store itself. */
  snapshot?: DocumentSnapshot;
}

/** State that belongs to one open document and travels with its tab. */
export const DOCUMENT_KEYS = [
  'history', 'historyLabels', 'savedProject', 'documentFile', 'cloudProjectId', 'cloudUpdatedAt', 'binaries',
  'editPath', 'selectedObjectId', 'selectedObjectIds', 'selectedSceneId', 'selectedAudioTrackId', 'selectedAudioClipId', 'selectedNodeIndex',
  'selectedNodeRing', 'selectedKeyframe', 'selectedShapeKeyframe', 'selectedColorKeyframe', 'selectedGradientKeyframe',
  'selectedDashKeyframe', 'selectedTrimKeyframe', 'selectedRemapKeyframe', 'selectedProgressKeyframe', 'selectedFilterKeyframe',
  'selectedCameraKeyframe', 'keySelection', 'multiFrame', 'playRange', 'time', 'zoom', 'pan', 'viewRotation',
] as const;

/** What the Deco Fill dialog asks for (roadmap 20). */
export interface DecoFillRequest {
  kind: DecoKind;
  /** Fill the selected object instead of the artboard. */
  inSelection?: boolean;
  grid?: Partial<Omit<DecoGridOptions, 'pattern'>>;
  vine?: DecoVineOptions;
  symbolId?: string;
  flowerSymbolId?: string;
  color?: string;
}

/** Symmetry brush settings (roadmap 20). */
export interface BrushSymmetry {
  mode: 'off' | SymmetryMode;
  /** Rotate / kaleidoscope copies round the centre (2..24). */
  copies: number;
  /** Mirror line direction in degrees (90 = vertical). */
  angle: number;
  cx: number | null;
  cy: number | null;
}

export interface EditorState {
  // --- undoable document ---
  history: History<Project>;
  /** One label per history state, kept step for step with `history` ("Move", "Fill color"):
   *  the name of the edit that produced that state. Read by the History panel (roadmap 13). */
  historyLabels: History<string>;
  // --- transient (never in history) ---
  binaries: Record<string, Uint8Array>;
  /** `deps`: library items the asset needs (roadmap 18), added when pasting into another document. */
  clipboard: { object: SceneObject; asset?: Asset; deps?: Asset[] }[] | null;
  keyframeClipboard: KeyframeClip | null;
  /** Multi-keyframe clipboard (spec 2026-11-19-key-selection): a copied key range, per object. */
  keysClipboard: KeysClip | null;
  /** Captured VectorStyle for Copy/Paste Style (transient; deep-copied on capture). */
  styleClipboard: VectorStyle | null;
  selectedObjectId: string | null;
  /** The full multi-selection (slice 36). `selectedObjectId` is the primary = last of this. */
  selectedObjectIds: string[];
  /** Symbol edit mode (slice 47 edit-mode): the symbol-asset ids entered, outermost-first.
   *  [] = editing the root scene. Transient view state (never in history). */
  editPath: string[];
  /** Button symbols (spec 2026-11-19-button-symbols): while editing a button, the one state the
   *  Stage previews (others hidden); null = everything. Cleared on entering/leaving a symbol. */
  buttonPreviewState: ButtonState | null;
  /** Trace Bitmap (roadmap 11): bumped by the "Trace Bitmap…" command so the Inspector opens the
   *  trace options for the selected picture. Transient. */
  traceBitmapRequest: number;
  /** Multi-keyframe selection on the Timeline (spec 2026-11-19-key-selection). Transient. */
  keySelection: KeySelection | null;
  /** The active scene in multi-scene mode (8b-3). null = use scene[0]. Transient. */
  selectedSceneId: string | null;
  /** The selected audio mixer lane (Timeline audio track), independent of stage object
   *  selection (task 5). null = none selected; the implicit default lane (id: null in the VM)
   *  is never selectable. Transient (never in history) — mirrors selectedObjectId. */
  selectedAudioTrackId: string | null;
  /** The selected audio clip (a Timeline clip click; roadmap 19): the Inspector's Sound section
   *  edits it. In the active scope (the project's clips, or the edited symbol's). Transient. */
  selectedAudioClipId: string | null;
  selectedNodeIndex: number | null;
  /** Which ring of the selected path the node tool addresses: 0 = primary `path`,
   *  k = `compoundRings[k-1]`. Only meaningful when selectedNodeIndex is non-null. */
  selectedNodeRing: number;
  selectedKeyframe: KeyframeRef | null;
  selectedShapeKeyframe: ShapeKeyframeRef | null;
  selectedColorKeyframe: ColorKeyframeRef | null;
  selectedGradientKeyframe: GradientKeyframeRef | null;
  selectedDashKeyframe: DashKeyframeRef | null;
  selectedTrimKeyframe: TrimKeyframeRef | null;
  selectedProgressKeyframe: ProgressKeyframeRef | null;
  selectedRemapKeyframe: RemapKeyframeRef | null;
  selectedFilterKeyframe: FilterKeyframeRef | null;
  /** A camera keyframe selected on the timeline's Camera row (spec 2026-11-18-camera-tool). */
  selectedCameraKeyframe: CameraKeyframeRef | null;
  time: number;
  playing: boolean;
  autoKey: boolean;
  onionSkin: boolean;
  /** Edit Multiple Frames (roadmap 16): while set, every frame-by-frame drawing whose key is
   *  exposed somewhere in frames first..last (1-based, inclusive) shows on the Stage at full
   *  strength and can be selected and transformed together. Null = off. */
  multiFrame: { first: number; last: number } | null;
  /** Loop playback range (roadmap 19): while set, Play loops frames first..last (1-based,
   *  inclusive) instead of the whole timeline. View state, never saved. Null = off. */
  playRange: { first: number; last: number } | null;
  /** Timeline frame thumbnails (roadmap 19): frame-by-frame keys show a picture of their drawing.
   *  A persistent view preference. */
  frameThumbnails: boolean;
  /** Captions (roadmap 19): the editor shows the current caption over the Stage. A persistent
   *  view preference. */
  showCaptions: boolean;
  /** Rich text (roadmap 17): the text object open for typing on the Stage and its selection
   *  (code points, start <= end). Null = not typing. Transient. */
  textEdit: { objectId: string; start: number; end: number } | null;
  /** Find and Replace panel (roadmap 17): open, the query, the replacement and the current hit
   *  id. Transient; the query survives closing the panel. */
  find: FindState;
  /** Keyboard shortcut overrides (roadmap 17), by command id: a chord, or null = no shortcut.
   *  Absent = the registry default. A per-user preference (survives newProject). */
  keyBindings: Record<string, StoredChord | null>;
  /** The user's saved commands (roadmap 17): replay steps saved from the History panel. */
  savedCommands: SavedCommand[];
  /** Outline panel (roadmap 17): open, filter text, hidden kinds. A view preference. */
  outline: { open: boolean; filter: string; hidden: OutlineCategory[] };
  snapEnabled: boolean;
  /** Snap-to-grid toggle (independent of snapEnabled) + the lattice spacing in content px. */
  gridEnabled: boolean;
  gridSize: number;
  /** Rulers and guides (spec 2026-11-19-rulers-guides): rulers along the Stage's top and left
   *  edges; guides shown (and snapped to); guides locked against dragging. Persistent prefs. */
  rulersVisible: boolean;
  guidesVisible: boolean;
  guidesLocked: boolean;
  /** Personal preset library (spec 2026-11-16-preset-library): the user's own motion presets,
   *  shared by every project. Not part of the project or its undo history; the app loads and
   *  saves it (browser storage). */
  presetLibrary: MotionPreset[];
  /** Filter presets (spec 2026-12-15-filter-presets): the user's own filter stacks, shared by every
   *  project like `presetLibrary`. Not part of the project or its undo history. */
  filterPresetLibrary: FilterPreset[];
  /** Brush library (roadmap 18): the user's own brushes, shared by every project like
   *  `filterPresetLibrary`. Not part of the project or its undo history. */
  brushLibrary: BrushPreset[];
  /** How far pen pressure moves the brush width, 0..1 (1 = the full range, as before). */
  brushPressureSensitivity: number;
  /** Stage-frame overlay: outline the artboard + dim everything outside it. */
  frameEnabled: boolean;
  /** Timeline horizontal zoom: a multiplier on the base 100 px/s scale (1 = 100%). */
  timelineZoom: number;
  /** Motion editor (spec 2026-11-15-motion-editor): the Timeline shows the graph instead of track rows. */
  graphEditorOpen: boolean;
  /** History panel expanded (roadmap 13). A persistent view preference (survives newProject). */
  historyPanelOpen: boolean;
  /** Workspace (roadmap 20): which panels show, where and how big. A per-user view preference
   *  (survives newProject; the app keeps it in browser storage). */
  workspace: WorkspaceLayout;
  /** Layouts the user saved by name (roadmap 20, slice 2). Kept in browser storage too. */
  savedWorkspaces: SavedWorkspace[];
  theme: Theme;
  zoom: number;
  pan: { x: number; y: number };
  /** Stage view rotation in degrees, (-180, 180] (roadmap 19). View only: the artwork and exports
   *  never turn. Turns about the artboard centre. */
  viewRotation: number;
  activeTool: ToolMode;
  /** Creation-time options for the primitive tools (used by the Stage drag, not stored
   *  parametrically on the asset — a stamped primitive is an ordinary editable path). */
  polygonSides: number;
  starPoints: number;
  starInnerRatio: number;
  /** Creation-time corner-radius (>=0) applied to stamped polygon/star primitives. */
  primitiveCornerRadius: number;
  /** Creation-time brush options (stroke width seed + 0..1 smoothing for strokeToPath). */
  brushSize: number;
  brushSmoothing: number;
  /** Tapered-brush profile (fraction of stroke length [0, 0.5], 0 = no taper) and whether to
   *  let captured pointer pressure scale the width (buildBrushWidthFn's pressureAtT hook). All
   *  default-off so a plain stroke stays the byte-identical `addVectorPath` commit. */
  brushTaperIn: number;
  brushTaperOut: number;
  brushUsePressure: boolean;
  /** Symmetry brush (roadmap 20): mirror or turn every Brush stroke about a centre. `cx` / `cy`
   *  null = the artboard centre. Editor-only, never saved. */
  brushSymmetry: BrushSymmetry;
  /** Pencil tool (roadmap 16): how a freehand line is cleaned up, and the stroke it draws. */
  pencilMode: PencilMode;
  pencilWidth: number;
  pencilColor: string;
  /** Paint bucket colour (spec 2026-11-15-paint-bucket-eraser): what the bucket fills with. */
  bucketColor: string;
  /** Copy Motion (roadmap 19): the copied motion clip. Transient: never saved, survives
   *  switching documents. */
  motionClipboard: MotionClip | null;
  /** Ink Bottle (roadmap 19): the stroke colour (#rrggbb) and width it gives a shape. */
  inkColor: string;
  inkWidth: number;
  /** Eraser diameter in scene units. */
  eraserSize: number;
  /** Lasso (spec 2026-11-18-lasso): drag a freehand loop, or click a polygon. */
  lassoMode: 'freehand' | 'polygon' | 'wand';
  /** Magic Wand (roadmap 18): color tolerance 0..100, contiguous only, and what fills the cutout. */
  wandTolerance: number;
  wandContiguous: boolean;
  wandFill: WandFill;
  /** Spray brush options (roadmap 12). */
  spray: SprayOptions;
  /** Free Transform warp mode (spec 2026-11-18-skew-distort): the Stage shows corner (distort) or
   *  3×3 mesh (envelope) handles on the selected drawing; null = off. */
  warpMode: 'distort' | 'envelope' | 'pins' | null;
  /** Painted weights (roadmap 18): the weight brush, or null when off. Transient. */
  weightPaint: WeightPaintState | null;
  /** True while a pen draft is in progress (so the keyboard handler can target it). */
  penDrafting: boolean;
  /** Incremented to ask an in-progress pen draft to cancel (keyboard -> usePathTools). */
  cancelPenRequested: number;
  toasts: Toast[];
  /** M9 interactivity: true while the editor is running the authored interactive session
   *  (preview mode) instead of showing the normal editing chrome/selection. Transient (never in
   *  history) — mirrors selectedAudioTrackId. */
  previewMode: boolean;
  /** In-editor master-timeline preview (M5 deferral, shipped with the master scrubber): while
   *  true, Play runs on the MASTER clock across scenes instead of the active scene's local
   *  clock. Transient (never in history) — mirrors previewMode. */
  masterPreview: boolean;
  // --- M10 cloud session identity — NOT a per-editing-session transient like the block above:
  // never in undo history and never persisted by the app (re-derived from the live Supabase
  // session on mount/auth-change by useCloudSession), but SURVIVES newProject/setProject, unlike
  // everything in the "transient" block above. Opening a project must not sign you out. ---
  /** M10 cloud session: signed-in user (id + email). null = signed out. Cleared on sign-out;
   *  re-derived from the Supabase session on app load (never restored from local storage by the
   *  app itself). */
  cloudUser: { id: string; email: string | null } | null;
  // --- back to transient (never in history), per-project this time ---
  /** M10 cloud link: the linked cloud project id. Transient (never in history). Cleared when
   *  the signed-in user changes (spec §5) to prevent RLS violations. */
  cloudProjectId: string | null;
  /** M10 cloud link: the project's updatedAt timestamp (ISO 8601). Transient (never in history).
   *  Paired with cloudProjectId, cleared together. */
  cloudUpdatedAt: string | null;

  // --- document identity (Roadmap 14 slice 3). Transient, per-project, never in history. ---
  /** The file the open document was opened from or last saved to. null = never saved. */
  documentFile: DocumentFile | null;
  /** `history.present` as of the last open/save. The document has unsaved changes whenever the
   *  present differs (by reference: projects are immutable, so undoing back to it is clean
   *  again). null = never saved, so any project counts as unsaved. */
  savedProject: Project | null;

  // --- document actions ---
  /** Document tabs (roadmap 18, spec 2026-12-16-document-tabs): every open document. The active
   *  one's state lives in the store as usual; the others keep a snapshot of their per-document
   *  state (DOCUMENT_KEYS) until switched to. Never empty. */
  documentTabs: DocumentTab[];
  activeDocumentId: string;
  /** Open a fresh, untitled document in a new tab and switch to it. */
  newDocumentTab(): void;
  /** Open `project` in a new tab (or in this tab when it is an untouched, empty Untitled). */
  openDocumentTab(project: Project, binaries?: Record<string, Uint8Array>, file?: DocumentFile): void;
  switchDocumentTab(id: string): void;
  /** Close a tab without asking (the UI asks about unsaved changes first). The last tab
   *  becomes a fresh Untitled. */
  closeDocumentTab(id: string): void;
  /** Move to the next (+1) or previous (-1) tab, wrapping. */
  cycleDocumentTab(step: 1 | -1): void;
  /** Replace the document. Pass `file` when it was opened from a file the user picked: the
   *  document then starts with no unsaved changes. Without it (template, recovered draft) it
   *  starts unsaved. */
  setProject(project: Project, binaries?: Record<string, Uint8Array>, file?: DocumentFile): void;
  /** Attach a file to the document without marking it saved (a recovered draft of that file:
   *  Save writes back to it, but its changes are still unsaved). */
  setDocumentFile(file: DocumentFile | null): void;
  /** `project` (default: the present) was just written to `file` (a Save). */
  markDocumentSaved(file: DocumentFile, project?: Project): void;
  newProject(): void;
  /** Descend into a symbol instance's scene to edit its internals (edit-in-place). */
  enterSymbol(assetId: string): void;
  /** Pop one edit-path level (exit the current symbol). */
  exitSymbol(): void;
  /** Truncate the edit path to `depth` (0 = root); breadcrumb navigation. */
  exitToDepth(depth: number): void;
  /** Commit `nextObjects` to the ACTIVE scene (root project.objects, or the edited symbol asset). */
  commitActiveScene(nextObjects: SceneObject[]): void;
  commit(next: Project): void;
  undo(): void;
  redo(): void;
  /** Jump to any history state by its position in (past..., present, future...), as the History
   *  panel does. Later states stay redoable. One call, however far it jumps. */
  jumpToHistory(index: number): void;
  addAsset(asset: Asset, bytes?: Uint8Array): void;
  /** Place an object for `assetId`. `at` (box assets: imported SVG / bitmap) centres the object
   *  on that stage point, e.g. where an image file was dropped. */
  addObject(assetId: string, at?: { x: number; y: number }): void;
  duplicateSelected(): void;
  copySelected(): void;
  cut(): void;
  paste(): void;
  copyKeyframe(): void;
  pasteKeyframe(): void;
  deleteSelectedKeyframe(): void;
  cutKeyframe(): void;
  retimeSelectedKeyframe(newTime: number): void;
  /** Motion editor (spec 2026-11-15-motion-editor): move one scalar keyframe in time (frame-snapped)
   *  and value in ONE commit, keeping its easing, and select it at its new time. A move onto
   *  another key's time, a locked object, or no change is a no-op. */
  moveScalarKeyframe(ref: KeyframeRef, time: number, value: number): void;
  /** Motion presets (spec 2026-11-15-motion-presets): apply a preset to every selected, unlocked
   *  object, starting at the playhead (one commit). Returns how many objects it animated. */
  applyMotionPreset(presetId: string, opts?: { duration?: number }): number;
  /** Save the selected object's transform animation to the personal preset library, so it shows
   *  up in every project. Returns the new preset's id, or null when the object has no transform
   *  keys spanning time. */
  saveMotionPreset(name: string): string | null;
  /** Rename / delete a library preset, or (undoably) one stored in the project. */
  renameMotionPreset(id: string, name: string): void;
  deleteMotionPreset(id: string): void;
  /** Replace the library (the app's load from browser storage). */
  setPresetLibrary(presets: MotionPreset[]): void;
  /** Copy a preset stored in this project into the personal library. */
  addPresetToLibrary(id: string): void;
  /** Merge a preset pack's presets into the library; throws when the file holds none. */
  importPresetPack(json: unknown): { added: number; skipped: number };
  /** The library as a shareable preset pack. */
  presetPack(name?: string): PresetPack;
  /** Motion editor: add a key to a scalar track at `ref.time` (frame-snapped) with the value the
   *  curve already has there, splitting the segment's easing so the motion is unchanged; selects
   *  it (an existing key at that time is just selected). */
  insertScalarKeyframe(ref: KeyframeRef): void;
  /** Motion editor: set the easing of the segment that STARTS at `ref` (one commit). */
  setScalarSegmentEasing(ref: KeyframeRef, easing: Easing): void;
  deleteSelectedObject(): void;
  reorderSelected(op: ReorderOp): void;
  moveObjectToTarget(draggedId: string, targetId: string): void;
  toggleObjectVisibility(id: string): void;
  toggleObjectLock(id: string): void;
  /** Guides (spec 2026-11-15-bitmap-import): make the given objects (default: the selection)
   *  guides — shown in the editor, never exported — or, when they all already are, clear it.
   *  One undo step; locked objects are skipped. */
  toggleGuide(ids?: string[]): void;
  renameObject(id: string, name: string): void;
  addVectorShape(shapeType: VectorShapeType, bounds: { x: number; y: number; width: number; height: number }): void;
  /** Click-to-place a text object (text tool one-shot; see addVectorShape for the shape). Reverts
   *  activeTool to 'select' after placement. */
  addTextObject(x: number, y: number): void;
  addVectorPath(path: PathData, styleSeed?: Partial<VectorStyle>): void;
  /** Multi-ring generalization of `addVectorPath` — `addVectorPath(path)` delegates to
   *  `addVectorOutline([path])` (they are semantically equivalent for a single ring; see the
   *  parity test). `rings` are assumed largest-first (outlineStroke's convention) — never
   *  re-sorted here. All rings are normalized together by the COMBINED bbox origin (union of
   *  every ring's `pathBounds`), so `rings[0]` becomes the asset's `path` and any remaining rings
   *  become `compoundRings` (omitted entirely when there are none — byte-clean, matching the
   *  boolean-op/outlineStroke convention). No-ops (no commit) on an empty `rings` array or when
   *  `rings[0]` has fewer than 2 nodes, mirroring `addVectorPath`'s own guard. */
  addVectorOutline(rings: PathData[], styleSeed?: Partial<VectorStyle>): void;
  /** Pencil tool (roadmap 16): clean up a freehand polyline (stage space) with `pencilStroke` in
   *  the current `pencilMode` and add it as a stroked path in `pencilColor` / `pencilWidth`. The
   *  new stroke is selected and the Pencil stays active. No-op for a stroke under two points. */
  addPencilStroke(points: PathPoint[]): void;
  /** Break Apart (roadmap 16) the selection in the active scope: groups ungroup, symbol instances
   *  become editable groups of copies, texts split into letters, one-letter texts become outlines.
   *  `outlines` carries outlines the host measured (by `textOutlineKey`); without one a letter is
   *  skipped. One undo step; notes and skips are toasted. */
  breakApartSelected(outlines?: Record<string, TextOutlineRegion[] | null>): void;
  /** Distribute to Layers (roadmap 16): move the selection (or a selected group's children) out of
   *  their groups to the top level, one Layers row each, keeping their look. */
  distributeSelectedToLayers(): void;
  /** Stamp a parametric polygon/star (slice 35). `spec` is in STAGE coords. */
  addPrimitive(spec: PrimitiveSpec): void;
  /** Re-edit a stamped primitive's param; no-op without a spec. autoKey ON -> keyframe on the
   *  mapped track (points->starPoints, rotation->primitiveRotation, others same-named) at the
   *  frame-snapped playhead, preserving an existing keyframe's easing; spec left untouched.
   *  autoKey OFF -> today's spec-overwrite + path regeneration (rotation converts degrees input
   *  to radians onto spec.rotation). */
  setPrimitiveParam(param: 'sides' | 'points' | 'innerRatio' | 'cornerRadius' | 'rotation', value: number): void;
  setPathData(path: PathData, structural?: { index: number; op: 'insert' | 'delete' }): void;
  setRingPathData(ring: number, path: PathData, structural?: { index: number; op: 'insert' | 'delete' }): void;
  /** Scissors (art-tools #4): cut the selected path at curve-parameter `t` along segment
   *  `segmentIndex` (de Casteljau, `cutPath` — engine). A closed path opens at the cut point
   *  (same object id); an open path splits into two objects (ONE commit). Gated (toast + no
   *  commit): non-vector-path target, a morphing (`shapeTrack`) path, a path with
   *  `compoundRings`, or a live-boolean result (`obj.boolean`). A degenerate/boundary cut
   *  (`cutPath` returns `{kind:'noop'}`) is a silent no-op — no toast, no commit. */
  cutSelectedPathAt(segmentIndex: number, t: number): void;
  /** Outline stroke (M6 feature): converts the selected path's STROKE into a filled shape
   *  (`outlineStroke` — engine), replacing the path with the offset ring(s) (largest first ->
   *  `path`, the rest -> `compoundRings`) and swapping stroke paint into fill paint. Identity is
   *  kept (same object id) — a GROUPED path is allowed (unlike scissors). Gated (toast + no
   *  commit): non-vector/non-path target, no visible stroke, a morphing (`shapeTrack`) path, a
   *  path with `compoundRings`, a live-boolean result or operand (`obj.boolean` /
   *  `operandIds.includes`), or a locked path (lock cascade). A degenerate outline (the engine
   *  returns no rings) is a silent no-op — no toast, no commit. */
  outlineStroke(): void;
  /** Blend (art-tools #9): Illustrator-style blend between the exactly-2 selected vector paths —
   *  produces `count` new intermediate path objects interpolating A -> B (`computeBlendSteps` —
   *  engine; pure geometry/style math lives there, this op owns only eligibility + scope/commit).
   *  A = the LOWER-zOrder of the two selected operands, B = the higher — SELECTION CLICK ORDER
   *  is irrelevant. Gated (toast + no commit): selection isn't exactly 2, either operand fails
   *  `isBlendEligible` (lock cascade checked FIRST, then group/instance/svg/text, live-boolean
   *  result or operand, `repeat`, `shapeTrack`, non-path/empty-path asset, `compoundRings`), or
   *  the engine returns null (count < 1). Each intermediate is bbox-normalized to a local origin
   *  (`applyBooleanResult`'s shift precedent), named `Blend 1..n`, `anchorMode: 'fraction'`,
   *  stacked by `nextZOrder` in A->B order, `base.opacity` from the step, no tracks, no
   *  primitive. A and B are left untouched (blend is additive, not destructive, unlike
   *  booleanOp). ONE commit; selection becomes the newly-created intermediates. Active-scene
   *  routed (works inside an entered symbol). */
  blendSelected(count: number, easing?: Easing): void;
  addShapeKeyframe(): void;
  removeShapeKeyframe(): void;
  selectShapeKeyframe(ref: ShapeKeyframeRef | null): void;
  selectColorKeyframe(ref: ColorKeyframeRef | null): void;
  removeSelectedColorKeyframe(): void;
  selectGradientKeyframe(ref: GradientKeyframeRef | null): void;
  removeSelectedGradientKeyframe(): void;
  setStrokeDasharray(dasharray: number[] | undefined): void;
  setStrokeDashoffset(value: number): void;
  drawOn(): void;
  selectDashKeyframe(ref: DashKeyframeRef | null): void;
  removeSelectedDashKeyframe(): void;
  /** Set a trim property (0..1, clamped). autoKey ON keyframes at the playhead (preserving an
   *  existing keyframe's easing); OFF writes the base value. Identity ({0,1,0}, trackless)
   *  normalizes trim back to absent. No-op while a dash pattern is set (dash wins). */
  setTrim(prop: TrimProperty, value: number): void;
  selectTrimKeyframe(ref: TrimKeyframeRef | null): void;
  removeSelectedTrimKeyframe(): void;
  selectRemapKeyframe(ref: RemapKeyframeRef | null): void;
  removeSelectedRemapKeyframe(): void;
  addMotionPath(objectId: string, path: PathData): void;
  removeMotionPath(objectId: string): void;
  setMotionPathOrient(objectId: string, orient: boolean): void;
  setMotionProgress(value: number): void;
  selectProgressKeyframe(ref: ProgressKeyframeRef | null): void;
  removeSelectedProgressKeyframe(): void;
  /** Attach the selected TEXT object to `pathObjectId` (text-on-path). Gated (toast + no
   *  commit): the selected object's asset isn't `kind: 'text'`, `pathObjectId` doesn't resolve
   *  in the active scope, the target isn't a vector `shapeType: 'path'`, or it's a live-boolean
   *  node (`obj.boolean`) — the same eligibility `resolveTextPath` (engine) checks, minus time.
   *  Sets `textPath: { pathObjectId, startOffset: 0 }`. Active-scene routed. One commit. */
  bindTextPath(pathObjectId: string): void;
  /** Detach the selected object's text-path binding: clears `textPath` AND strips any
   *  `tracks.textPathOffset` (orphan-track precedent — `omitPrimitiveTracks`/`dropTrimAndDash`),
   *  byte-clean. No-op (no commit) when not bound. One commit. */
  unbindTextPath(): void;
  /** Per-character text animation (spec 2026-11-16-text-animator) on the selected text object:
   *  `preset` starts from a ready-made animator (starting at the playhead when there is none yet),
   *  `patch` merges on top (`from` merges too); null removes it. Invalid values are refused with a
   *  toast. One undo step. */
  setTextAnimator(patch: Partial<TextAnimator> | null, preset?: string): void;
  /** Edit the selected text object's path-offset (pathLength-normalized). No-op unless bound
   *  (`obj.textPath` present). autoKey ON -> keyframe `tracks.textPathOffset` at the frame-
   *  snapped playhead, preserving an existing keyframe's easing (setPrimitiveParam/setTrim
   *  duality). autoKey OFF -> writes the base `textPath.startOffset` (the field setProperty
   *  cannot reach: setProperties' `!obj.isGroup && !s.autoKey` gate no-ops for a non-group with
   *  autoKey off, and there is no `base` fallback for a non-Transform2D member). */
  setTextPathOffset(value: number): void;
  /** Edit the selected text object's ASSET fields (content/fontSize/fill/fontFamily/textAnchor)
   *  — task 3's Inspector Text panel. Text asset fields are STATIC (no tracks/autoKey), so this
   *  is a plain asset replace + commit, unlike setProperty/setTextPathOffset. Lock cascades from
   *  a parent group — gated FIRST (toast + no commit), before resolving the asset, mirroring
   *  bindTextPath/unbindTextPath/setTextPathOffset. Active-scene routed: the selected object is
   *  resolved via selectActiveObjects so a text object inside a symbol still finds its (global)
   *  asset. No-op (silent) when the selected object's asset isn't `kind: 'text'` — mirrors
   *  setVectorStyle/setVectorColor/setVectorGradient's silent kind-mismatch guard. One commit. */
  /** Patch the selected text's asset. A key set to `undefined` is removed (rich-text fields stay
   *  absent, for parity). */
  setTextAssetFields(
    patch: Partial<
      Pick<
        TextAsset,
        | 'content' | 'fontSize' | 'fill' | 'fontFamily' | 'textAnchor' | 'width' | 'align' | 'lineHeight'
        | 'paragraphSpacing' | 'bold' | 'italic' | 'underline' | 'letterSpacing' | 'styles' | 'field'
      >
    >,
  ): void;
  deleteSelectedNode(): void;
  insertNode(ring: number, segmentIndex: number, t: number): void;
  toggleSelectedNodeSmooth(): void;
  joinSelectedNode(): void;
  breakSelectedNode(): void;
  selectNode(index: number | null, ring?: number): void;
  selectObject(id: string | null): void;
  toggleObjectSelection(id: string): void;
  selectObjects(ids: string[]): void;
  /** Group containers (slice 45): a group is a real container object; children via parentId. */
  groupSelected(): void;
  ungroupSelected(): void;
  /** Layer parenting (roadmap 20): make `childId` follow `targetId`'s whole transform (null stops
   *  following), keeping it in place on screen at the playhead. Refused with a toast for a grouped
   *  object, itself, or a loop. */
  setObjectFollow(childId: string, targetId: string | null): void;
  /** Nested symbols (slice 47a): move the selected top-level objects into a new reusable
   *  SymbolAsset and replace them with one instance referencing it (visually identical). */
  createSymbol(opts?: { button?: boolean }): void;
  /** Place a fresh instance of a symbol into the active scene (slice 47d). Cycle-guarded. */
  placeSymbolInstance(symId: string): void;
  /** Place a symbol instance with its content-centre at scene point (x, y) — drag-to-place. (47d) */
  placeSymbolInstanceAt(symId: string, x: number, y: number): void;
  /** Data tables (roadmap 16): add one to the Library. */
  /** Keyboard shortcut overrides (roadmap 17 slice 7). */
  setKeyBinding(commandId: string, chord: StoredChord | null): void;
  resetKeyBinding(commandId: string): void;
  resetAllKeyBindings(): void;
  setKeyBindings(bindings: Record<string, StoredChord | null>): void;
  /** Save history steps (indices as the History panel numbers them) as a command. Returns its id,
   *  or null (with a toast) when a step cannot be replayed. */
  saveHistoryStepsAsCommand(name: string, indices: number[]): string | null;
  renameSavedCommand(id: string, name: string): void;
  deleteSavedCommand(id: string): void;
  setSavedCommands(list: SavedCommand[]): void;
  /** Replay steps on the current selection as ONE undo step named `label`; `runCommand` runs a
   *  palette command by id (the registry lives in ui-core). Returns whether anything changed. */
  runReplaySteps(steps: readonly ReplayStep[], label: string, runCommand: (id: string) => void, step?: ReplayStep | null): boolean;
  /** Go to an object anywhere in the document: switch scene, enter the symbols on `path`
   *  (outermost first), select it (Find and Replace, Outline). */
  revealObject(target: { sceneId?: string; path?: string[]; objectId?: string }): void;
  /** Outline panel (roadmap 17 slice 6). `open` omitted = toggle. */
  toggleOutlinePanel(open?: boolean): void;
  setOutlineFilter(filter: string): void;
  toggleOutlineCategory(category: OutlineCategory): void;
  /** Find and Replace (roadmap 17 slice 5). */
  openFind(kind?: FindKind): void;
  closeFind(): void;
  setFindQuery(patch: Partial<FindPanelQuery>): void;
  setFindReplacement(replacement: string): void;
  /** Go to the next (or previous) hit: switch scene, enter its symbols, select its object. */
  findNext(direction?: 1 | -1): void;
  /** Go to one hit by id (a click in the results list). */
  goToFindHit(id: string): void;
  /** Replace the current hit, then move to the next one. One undo step. */
  replaceCurrent(): void;
  /** Replace every hit in scope. One undo step. Returns how many sites changed. */
  replaceAll(): number;
  /** Open a text object for typing on the Stage (selects it). */
  beginTextEdit(objectId: string): void;
  endTextEdit(): void;
  /** The typed text's selection, in code points. */
  setTextEditSelection(start: number, end: number): void;
  /** Replace the selected text's content, keeping its styles on their characters. */
  setTextContent(content: string): void;
  /** Style the selected characters while typing, else the whole text block. */
  applyTextStyle(patch: TextSpanStyle): void;
  addDataTable(table: DataAsset): void;
  /** Replace a table's columns and rows (Re-import); every property it drives re-bakes. */
  reimportDataTable(assetId: string, data: { columns: string[]; rows: DataAsset['rows']; fileName?: string }): void;
  /** Drive a numeric property of an object in the active scene; bakes at once. One undo step. */
  bindDriver(objectId: string, prop: AnimatableProperty, driver: PropertyDriver): void;
  /** Stop driving it: the baked keys stay, or with `restore` its own keys come back. */
  unbindDriver(objectId: string, prop: AnimatableProperty, opts?: { restore?: boolean }): void;
  /** Add an imported symbol (a Lottie animation, roadmap 16) and the assets it uses to the
   *  library, and place one instance with its stage centred on (x, y) — the artboard centre by
   *  default — in one undo step. */
  importSymbol(symbol: SymbolAsset, assets: Asset[], opts?: { x?: number; y?: number }): void;
  /** Repoint a symbol instance at a different symbol, preserving its transform (slice 47d). */
  swapSymbol(instanceId: string, newSymId: string): void;
  /** Rename any asset (library symbol, svg, audio). Empty/whitespace keeps the old name. (47d) */
  renameAsset(assetId: string, name: string): void;
  /** Delete a library symbol — blocked (toast) while any instance references it; prunes its
   *  now-orphaned internal vector/svg assets. (47d) */
  deleteSymbol(symId: string): void;
  /** Delete a non-symbol asset (svg/audio) — blocked (toast) while any object or audio clip
   *  references it. Symbols use deleteSymbol. (47d) */
  deleteAsset(assetId: string): void;
  /** Boolean path ops (slice 46): combine the selected vector shapes into one (possibly
   *  compound/holed) path object, destructively replacing the sources. */
  booleanOp(op: BoolOp, opts?: { live?: boolean }): void;
  /** Move `id` into the group `newParentId` (or to root when null), preserving its world
   *  position via bake-out/unbake-in across the group chain (drag-reparent, slice 45f). */
  reparentObject(id: string, newParentId: string | null): void;
  /** Write a group container's static base transform directly (unused since 45b; the group
   *  transform is normally edited via setObjectsTransforms/nudgeSelected — base when auto-key
   *  is off, keyframes when on, slice 45d). */
  setGroupTransform(id: string, partial: Partial<Record<'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation', number>>): void;
  /** Frame-by-frame (spec 2026-11-07, slice 2). Every verb below targets `selectTargetFrameLayer`
   *  (the selected frame layer, or the one holding the selection), works at the frame-snapped
   *  playhead, is undoable, and no-ops (toast) without an unlocked target layer. */
  /** Add an empty frame layer with one blank key at the playhead; selects it. */
  newFrameLayer(): void;
  /** Image-sequence import (spec 2026-11-16-image-sequence): `images` (already imported assets, in
   *  play order) become a new frame layer, one key per picture from the playhead, `hold` frames
   *  each, the first picture centred on the artboard. One undo step; selects the layer. */
  importImageSequence(images: ImageAsset[], opts?: { hold?: number; name?: string }): void;
  /** Video reference import (roadmap 18): like importImageSequence, plus `guide` (drawn in the
   *  editor only, never exported) and the soundtrack as an audio clip from the same frame. */
  importVideo(images: ImageAsset[], opts: { name: string; hold?: number; guide?: boolean; audio?: { asset: AudioAsset; bytes: Uint8Array } }): void;
  /** Wrap the selected top-level objects in a new frame layer as its first key (at the playhead). */
  convertToFrameLayer(): void;
  /** Convert the selected tweened objects to frame-by-frame layers (roadmap 18): one static drawing
   *  every `every` frames (1 = every frame, 2 = on twos). One undo step. */
  convertTweenToFrames(every?: number): void;
  /** F6: new key at the playhead pre-filled with a deep copy of the drawing shown there. */
  insertFrameKeyframe(): void;
  /** F7: new empty key at the playhead. */
  insertBlankFrameKeyframe(): void;
  /** F5: hold the current drawing `n` (default 1) frames longer. */
  insertFrames(n?: number): void;
  /** Shift+F5: hold the current drawing `n` (default 1) frames shorter; a collapsed key is cleared. */
  removeFrames(n?: number): void;
  /** Shift+F6: delete the key starting at the playhead and its drawing (the only key just empties). */
  clearFrameKeyframe(): void;
  /** Move a key of the target layer (frame-snapped, clamped between its neighbours). */
  moveFrameKeyTo(keyId: string, time: number): void;
  /** Set or clear (empty string / undefined) a key's frame label. */
  setFrameKeyLabel(keyId: string, label: string | undefined): void;
  /** Jump the playhead to the target layer's previous/next key. */
  stepFrameKey(direction: -1 | 1): void;
  /** Shape tween (spec 2026-11-13): morph the drawing of the key under the playhead into the next
   *  key's drawing. Re-running re-bakes from the current drawings (Update Shape Tween); `easing`
   *  defaults to the existing tween's, else linear. One undo step; a refusal toasts. */
  createShapeTween(easing?: Easing): void;
  /** Remove the shape tween of the key under the playhead (its drawing holds again). */
  removeShapeTween(): void;
  /** Shape hints (spec 2026-11-14-shape-hints): replace the hints of the tween on `keyId` and
   *  re-bake (one undo step; `[]` clears). Points are frame-layer local. */
  setShapeHints(keyId: string, hints: ShapeHint[]): void;
  /** Add a hint to the tween under the playhead, placed on both outlines (≤ 26). */
  addShapeHint(): void;
  /** Remove every hint from the tween under the playhead. */
  removeShapeHints(): void;
  /** Bones / IK (spec 2026-11-13-bone-tool). All active-scene aware and undoable. */
  /** New bone dragged from `joint` to `tip` (active-scene coords), under bone `parentId` when
   *  given. Selects it and returns its id (null when refused or too short). */
  addBone(joint: PathPoint, tip: PathPoint, parentId?: string): string | null;
  /** Move `objectIds` (non-bones) into bone `boneId`, keeping where they render. */
  attachToBone(boneId: string, objectIds: string[]): void;
  /** Move drawings out of their bone to the armature's parent, keeping where they render. */
  detachFromBone(objectIds: string[]): void;
  /** Pose: IK the chain so `boneId`'s tip reaches `target` (`fk` rotates only that bone). Writes
   *  rotation keys at the playhead when auto-key is on (or a track exists), else the base. */
  poseBoneTip(boneId: string, target: PathPoint, opts?: { fk?: boolean }): void;
  /** Edit a bone's spec; `undefined`/`false` clears an optional field (limits, pinned). */
  setBoneSpec(boneId: string, partial: Partial<BoneSpec>): void;
  /** Back to rest: rotation 0 and no rotation keys on that bone. */
  resetBonePose(boneId: string): void;
  /** Bone skinning (spec 2026-11-14-bone-skinning): bind one rect/ellipse/path drawing to
   *  `boneIds` at the current pose (a rect/ellipse becomes a path; the outline is densified).
   *  Re-binding a skinned drawing re-captures it at the current pose. */
  bindSkin(objectId: string, boneIds: string[]): void;
  /** Remove a drawing's skin; it keeps its rest outline. */
  unbindSkin(objectId: string): void;
  /** Painted weights (roadmap 18): open (or with null close) the weight brush for the selected
   *  skinned drawing, on one of its bones. */
  setWeightPaint(paint: Partial<WeightPaintState> | null): void;
  /** Replace a skinned drawing's per-node weights (one stroke = one undo step). */
  setSkinWeights(objectId: string, weights: number[][]): void;
  /** Mask layers (spec 2026-11-13, slice 2). All active-scene aware and undoable. */
  /** Topmost selected object becomes the mask; every other selected object is masked by it. */
  createMask(): void;
  /** Turn a mask back into an ordinary object and unlink everything it masked. Defaults to the
   *  selected mask, or the mask of the selected masked object. */
  releaseMask(maskId?: string): void;
  /** Unlink the selected objects from their masks (they render unmasked). */
  unmaskSelected(): void;
  /** Mask modes (spec 2026-11-14-mask-modes): set a mask's type (alpha / luminance) and/or
   *  inversion. Defaults to the selected mask; one undo step. */
  setMaskStyle(patch: { maskType?: 'alpha' | 'luminance'; maskInvert?: boolean }, maskId?: string): void;
  /** Filters (spec 2026-11-13-filters, slice 2). Act on the single selected object in the active
   *  scene; each is one undoable step. */
  addFilter(kind: FilterKind): void;
  /** Remove a filter and its param tracks. */
  removeFilter(filterId: string): void;
  /** Move a filter one place earlier (-1) or later (+1) in the stack. */
  moveFilter(filterId: string, dir: -1 | 1): void;
  /** Flip a filter's enabled flag (disabled filters are skipped, not removed). */
  toggleFilter(filterId: string): void;
  /** Set a filter param (clamped). autoKey ON keyframes `filterTracks` at the snapped playhead;
   *  OFF writes the static param. */
  setFilterParam(filterId: string, param: string, value: number): void;
  /** Set a dropShadow/glow color (static). */
  setFilterColor(filterId: string, color: string): void;
  /** Bevel: the shadow color (roadmap 17). */
  setFilterShadowColor(filterId: string, color: string): void;
  /** Gradient glow / bevel: the color ramp (at least two stops). */
  setFilterRamp(filterId: string, ramp: GradientStop[]): void;
  /** Filter presets (spec 2026-12-15-filter-presets). Save the selected object's filter stack
   *  (params at the playhead) to the library; returns the new id, or null without filters. */
  saveFilterPreset(name: string): string | null;
  /** Apply a preset (own or built-in) to every selected unlocked object in one undo step.
   *  Returns how many objects changed. */
  applyFilterPreset(presetId: string, mode?: 'replace' | 'append'): number;
  renameFilterPreset(id: string, name: string): void;
  deleteFilterPreset(id: string): void;
  setFilterPresetLibrary(presets: FilterPreset[]): void;
  /** HTML publish settings saved in the document (null clears them). One undo step. */
  setHtmlPublishSettings(settings: HtmlPublishSettings | null): void;
  /** Save a custom curve as a named ease in the document (roadmap 18); same name replaces it. */
  saveEase(name: string, easing: CubicBezierEasing): void;
  /** Remove a saved ease. */
  deleteEase(id: string): void;
  /** Bitmap fill (roadmap 18): fill the selected shapes with a library picture, change its
   *  offset / rotation / scale (merged over the current fill), or with null go back to the plain
   *  fill. One undo step. */
  setBitmapFill(fill: (Partial<BitmapFill> & { imageId?: string }) | null): void;
  /** Modify › Shape (roadmap 19): Smooth, Straighten, Optimize Curves or Expand Fill / Inset
   *  every selected path, one undo step; returns how many shapes changed (0 toasts why). */
  modifyShape(op: ShapeModifyOp): number;
  /** Soften Fill Edges (roadmap 19): banded soft edges for every selected closed path, one undo
   *  step; returns how many shapes were softened (0 toasts why). */
  softenFillEdges(opts: SoftenOptions): number;
  /** Copy Motion (roadmap 19): lift the selected object's animation into the motion clipboard.
   *  False (with a toast) when nothing is selected. */
  copyMotion(): boolean;
  /** Loop playback range (roadmap 19): turn it on (frames 1..end, or the selected key range) or
   *  off. */
  setPlayRange(on: boolean): void;
  /** Move the loop range's ends (1-based frames; swapped when reversed). No-op while off. */
  setPlayRangeFrames(first: number, last: number): void;
  toggleFrameThumbnails(): void;
  /** Accessibility for published HTML (roadmap 19) on `ids` (default the selection); null, '' or
   *  false clears a field. One undo step. */
  /** Captions (roadmap 19): add a track from SRT / WebVTT text (one undo step); returns its id,
   *  or null (with a toast) when the text has no cues. */
  importCaptions(text: string, opts?: { label?: string; lang?: string }): string | null;
  /** Remove one track, or every track when `id` is left out (one undo step). */
  removeCaptionTrack(id?: string): void;
  /** The track the player and video use. */
  setDefaultCaptionTrack(id: string): void;
  toggleCaptions(): void;
  setAccessibility(patch: { name?: string | null; description?: string | null; tabIndex?: number | null; hidden?: boolean | null }, ids?: string[]): void;
  /** Turn the Stage view (roadmap 19); 0 resets. Normalised to (-180, 180]. */
  setViewRotation(deg: number): void;
  /** Paste Motion / Paste Properties (roadmap 19): paste the clipboard's chosen parts onto every
   *  selected object from the playhead, one undo step; returns how many objects changed. */
  pasteMotion(opts?: { parts?: readonly MotionPart[]; staticValues?: boolean }): number;
  /** Library management (roadmap 17): copy a symbol (own shapes, same folder); returns its id. */
  duplicateSymbol(symId: string): string | undefined;
  /** A new empty symbol, opened for editing (Animate's New Symbol); returns its id. */
  newSymbol(name?: string, folderId?: string | null): string;
  /** Delete every library item the timeline doesn't reach, in one undo step; returns how many. */
  deleteUnusedItems(): number;
  /** Replace a bitmap's pixels in place: every object showing it updates. */
  replaceBitmap(imageId: string, image: Pick<ImageAsset, 'dataUrl' | 'mimeType' | 'width' | 'height'> & { name?: string }): void;
  /** Bitmap smoothing on (default) or off (sharp pixels). */
  setBitmapSmoothing(imageId: string, smoothing: boolean): void;
  /** Point a bitmap object at another library bitmap, keeping its transform (Swap Bitmap). */
  swapBitmap(objectId: string, imageId: string): void;
  /** Copy items (and what they need) from another library (an external .savig or My Library)
   *  into this document, sounds included; one undo step. Returns the new items' ids. */
  importFromLibrary(source: { project: Project; binaries?: Record<string, Uint8Array> }, ids: string[], folderId?: string | null): string[];
  importFilterPresetPack(json: unknown): { added: number; skipped: number };
  filterPresetPack(name?: string): import('@savig/engine').FilterPresetPack;
  selectFilterKeyframe(ref: FilterKeyframeRef | null): void;
  removeSelectedFilterKeyframe(): void;
  selectObjectOrGroup(id: string): void;
  toggleObjectOrGroup(id: string): void;
  selectObjectsExpandingGroups(ids: string[]): void;
  setProperty(property: AnimatableProperty, value: number): void;
  setProperties(updates: Partial<Record<AnimatableProperty, number>>): void;
  /** Set per-instance internal-timeline timing (slice 47c) on the selected symbol instance. */
  setSymbolTiming(partial: Partial<SymbolTiming>): void;
  /** Enable/disable a keyframed time-remap on the selected instance (47c). Enable seeds an identity
   *  curve (or a single 0->0 keyframe for a zero-duration symbol); disable clears symbolTimeTrack. */
  toggleSymbolTimeRemap(): void;
  /** Upsert a time-remap keyframe at the frame-snapped playhead (value = internal-clock seconds). */
  setSymbolTimeRemap(value: number): void;
  /** Set a symbol's manual duration override (seconds; 0 = auto/intrinsic). Affects every instance. (47c) */
  setSymbolDuration(symId: string, duration: number): void;
  /** Merge a partial RepeatSpec onto the selected object (enable-default when absent), routed
   *  through normalizeRepeat (art-tools #3). No-op unless `canRepeat` (non-group, non-instance
   *  leaf) and a non-finite field in the merged result rejects the whole write (repeat unchanged). */
  setRepeat(partial: Partial<RepeatSpec>): void;
  /** Toggle the repeater off (repeat undefined) or on (defaults {count:2, dx:0, dy:0, rotate:0,
   *  scale:1, stagger:0}) for the selected object. No-op unless `canRepeat`. */
  toggleRepeat(): void;
  /** Set the ACTIVE artboard's size: the edited symbol's width/height in symbol-edit mode,
   *  else the root meta.width/height. Clamps each dim to an integer >= 1; no-ops when unchanged.
   *  Content is not moved. Undoable (routed through commit). */
  setStageSize(width: number, height: number): void;
  /** Toggle the symbol-level content-clip flag (slice 47e). When true, every instance of this
   *  symbol clips its rendered content to the [0,width]×[0,height] box. */
  setSymbolClip(symId: string, clip: boolean): void;
  /** 9-slice scaling (roadmap 13): set the symbol's grid (insets from its box edges), `true` for a
   *  default grid, or null to turn it off. Partial grids merge into the current one; values are
   *  clamped so a middle cell remains. Affects every instance; one undo step. */
  setSymbolScale9(symId: string, grid: Partial<Scale9Grid> | true | null): void;
  /** Button symbols (spec 2026-11-19-button-symbols): make a symbol a button (its instances switch
   *  Up/Over/Down on hover and press in interactive players) or an ordinary clip again. */
  setSymbolButton(symId: string, button: boolean): void;
  /** Button sounds (roadmap 19): the audio asset a button symbol's instances play as they enter
   *  `state`; null clears it. Undoable. */
  setButtonSound(symId: string, state: ButtonState, assetId: string | null): void;
  /** Set which button states the selected object (inside a button symbol) shows in. The default
   *  set (Up, Over, Down) clears the field. Undoable. */
  setButtonStates(states: ButtonState[]): void;
  /** Preview one button state on the Stage while editing a button (null = all content). */
  setButtonPreviewState(state: ButtonState | null): void;
  /** Select a key range across objects (null clears). Clears any single-keyframe selection. */
  selectKeyRange(sel: KeySelection | null): void;
  /** Move the selected keys by `dt` seconds (frame-snapped, never before 0). One undo step. */
  moveKeySelection(dt: number): void;
  /** Stretch the selected keys so the range ends at `newEnd` (start fixed, frame-snapped). */
  stretchKeySelection(newEnd: number): void;
  /** Play the selected keys backwards (Reverse Keyframes). */
  reverseKeySelection(): void;
  deleteKeySelection(): void;
  copyKeySelection(): void;
  cutKeySelection(): void;
  /** Paste the copied key range at the playhead (onto the same objects, or the one selected
   *  object when a single object's keys were copied). Selects what was pasted. */
  pasteKeys(): void;
  /** Set or clear the per-instance freeze flag on the selected symbol instance (slice 47f).
   *  When true, the instance's internal clock is forced to 0 (first frame). */
  setInstanceFreeze(freeze: boolean): void;
  /** Set or clear the per-instance tint override on the selected symbol instance (slice 47f).
   *  Pass undefined to remove the tint (no overlay). */
  setInstanceTint(tint: { color: string; amount: number } | undefined): void;
  setAnchor(anchorX: number, anchorY: number): void;
  setVectorStyle(updates: Partial<VectorStyle>): void;
  setVectorColor(property: ColorProperty, value: string): void;
  setVectorGradient(property: ColorProperty, gradient: Gradient | undefined): void;
  /** Capture the selected vector's asset style into the style clipboard. */
  copyStyle(): void;
  /** Apply the style clipboard to every selected vector object (WYSIWYG: clears the pasted
   *  properties' animation tracks; skips dash fields on trimmed targets). One commit. */
  pasteStyle(): void;
  /** Eyedropper core: with a selection, restyle it from `sourceObjectId` (paste semantics) in one
   *  commit; with no selection, copy the source's style to the clipboard instead. */
  applyStyleFrom(sourceObjectId: string): void;
  nudgeSelected(dx: number, dy: number): void;
  /** Set any of x/y/scaleX/scaleY/rotation for several objects in one commit (group
   *  transform; slice 40 scale, slice 41 rotate). Only the provided fields are written. */
  setObjectsTransforms(updates: { id: string; x?: number; y?: number; scaleX?: number; scaleY?: number; rotation?: number }[]): void;
  /** Align (6 edges) / distribute (equal-gap) the multi-selection in one undo step (slice 43). */
  alignSelected(edge: AlignEdge): void;
  distributeSelected(axis: DistributeAxis): void;
  /** Distribute the selection by equal CENTER spacing along the axis (needs >=3). */
  distributeCentersSelected(axis: DistributeAxis): void;
  distributeSpacingSelected(axis: DistributeAxis, gap: number): void;
  /** Center the selection's combined bbox on the artboard (align-to-artboard). Works for >=1 object. */
  centerOnCanvas(): void;
  alignToCanvas(edge: AlignEdge): void;
  selectKeyframe(ref: KeyframeRef | null): void;
  removeSelectedKeyframe(): void;
  setSelectedKeyframeEasing(easing: Easing): void;
  setSelectedKeyframeRotationMode(mode: RotationMode): void;
  setSelectedShapeKeyframeMorph(mode: MorphMode): void;
  setSelectedShapeKeyframeCorrespondence(correspondence: number[] | undefined): void;
  setSelectedNodeEasing(easing: Easing | undefined): void;

  // --- multitrack audio (mixer lanes + clip timing/fades) ---
  addAudioTrack(): void;
  renameAudioTrack(trackId: string, name: string): void;
  setAudioTrackProps(trackId: string, props: { gain?: number; muted?: boolean; solo?: boolean; pan?: number; filter?: AudioFilter | null }): void;
  removeAudioTrack(trackId: string): void;
  addAudioClip(assetId: string): void;
  setAudioClipTiming(clipId: string, timing: { startTime?: number; inPoint?: number; outPoint?: number }): void;
  setAudioClipTrack(clipId: string, trackId: string | null): void;
  setAudioClipFades(clipId: string, fades: { fadeIn?: number; fadeOut?: number }): void;
  removeAudioClip(clipId: string): void;
  /** Sound sync, repeat count, loop and volume of a clip in the active scope (roadmap 19).
   *  `sync: null` or 'stream' clears it; `repeat` below 2 clears it. */
  setAudioClipSound(clipId: string, sound: { sync?: SoundSync | null; repeat?: number | null; loop?: boolean; volume?: number }): void;
  /** Select an audio clip (Timeline clip click); null clears. Transient. */
  selectAudioClip(clipId: string | null): void;
  /** Select an audio mixer lane (Timeline lane-header click). Transient — plain `set`, not
   *  undoable (mirrors `selectObject`). Independent of stage object selection. */
  selectAudioTrack(trackId: string | null): void;

  // --- M9 interactivity/scripting (behaviors + variables + preview mode) ---
  /** Add a behavior. `objectId: null` -> a project-level global handler
   *  (`project.interactions.handlers`, created conditionally); otherwise the object's own
   *  `behaviors[]`, wherever that object lives (root `objects[]` or any `scenes[i].objects` —
   *  NOT gated on the currently active scene/symbol). `id` is freshly assigned (`newId()`).
   *  Silent no-op (no commit) when a non-null `objectId` doesn't resolve anywhere. */
  addBehavior(objectId: string | null, behavior: Omit<Behavior, 'id'>): void;
  /** Merge `patch` onto the named behavior's fields (the `id` itself is immutable). Silent no-op
   *  when the object or the behavior id doesn't resolve. */
  updateBehavior(objectId: string | null, behaviorId: string, patch: Partial<Omit<Behavior, 'id'>>): void;
  /** Remove one behavior. Deleting an object's LAST behavior strips its `behaviors` field
   *  entirely (byte-clean); deleting the project's last handler drops `interactions.handlers`,
   *  and — with no `variables` left either — drops `interactions` itself. Silent no-op when the
   *  object or the behavior id doesn't resolve. */
  removeBehavior(objectId: string | null, behaviorId: string): void;
  /** Upsert a project-level variable declaration (`project.interactions.variables`, created
   *  conditionally). A duplicate `name` REPLACES the existing entry (documented upsert) rather
   *  than erroring or appending a second one. */
  addVariable(name: string, initial: number | string | boolean): void;
  /** Replace an EXISTING variable's initial value. Silent no-op when `name` isn't declared
   *  (use `addVariable` to create one). */
  updateVariable(name: string, initial: number | string | boolean): void;
  /** Remove a declared variable. Removing the last one drops `interactions.variables`, and —
   *  with no `handlers` left either — drops `interactions` itself. Silent no-op when `name`
   *  isn't declared. */
  removeVariable(name: string): void;
  /** Enter interactive preview: sets `previewMode` and clears object + keyframe selection (the
   *  authored session owns runtime state instead). Transient — plain `set`, never an undo step. */
  enterPreview(): void;
  /** Exit interactive preview (`previewMode: false`). Transient — plain `set`, never an undo step. */
  exitPreview(): void;

  // --- cloud session + project link (M10) ---
  /** Set the signed-in user, or sign out (user: null). A different user id automatically
   *  clears the cloud project link (spec §5 RLS safety — prevents targeting a previous user's
   *  row after account switches). Same user id with different email keeps the link. Transient. */
  setCloudUser(user: { id: string; email: string | null } | null): void;
  /** Link this local project to a cloud project. Transient — never an undo step. */
  setCloudLink(projectId: string, updatedAt: string): void;
  /** Unlink this local project from the cloud (clear cloudProjectId + cloudUpdatedAt). */
  clearCloudLink(): void;

  // --- scene lifecycle actions (8b-3) ---
  addScene(): void;
  deleteScene(sceneId: string): void;
  reorderScene(sceneId: string, toIndex: number): void;
  renameScene(sceneId: string, name: string): void;
  setSceneDuration(sceneId: string, duration: number): void;
  selectScene(sceneId: string): void;
  setSceneTransition(sceneId: string, transition: Transition): void;
  /** Toggle in-editor master-timeline playback (transient — plain set, never an undo step). */
  toggleMasterPreview(): void;
  /** Seek the MASTER timeline: maps master time onto (scene, local playhead) via sceneAtTime,
   *  selecting the mapped scene when it differs from the active one (selectScene invariants —
   *  selection/editPath cleared — but the mapped local time is kept, not reset to 0). */
  seekMaster(masterTime: number): void;

  // --- transport / view actions ---
  /** Move the playhead, clamped to [0, duration]. `pastEnd` lifts the upper clamp (the frame
   *  strip: Flash lets you pick an empty cell past the end, then F5/F6/F7 extends the layer). */
  seek(time: number, opts?: { pastEnd?: boolean }): void;
  setPlaying(playing: boolean): void;
  toggleAutoKey(): void;
  toggleOnionSkin(): void;
  /** Turn Edit Multiple Frames on (range: every frame of the timeline being edited) or off. */
  setEditMultipleFrames(on: boolean): void;
  /** Set the Edit Multiple Frames range (1-based frames, clamped and ordered). */
  setMultiFrameRange(first: number, last: number): void;
  /** Select every unlocked, visible frame-by-frame drawing in the Edit Multiple Frames range
   *  (the whole timeline when the mode is off). */
  selectFramesInRange(): void;
  toggleSnap(): void;
  setSnapEnabled(b: boolean): void;
  toggleGrid(): void;
  setGridSize(n: number): void;
  /** Rulers and guides (spec 2026-11-19-rulers-guides). Guide edits are undoable; `index` is the
   *  guide's position in `project.guides`. Moving or removing is refused while guides are locked. */
  toggleRulers(): void;
  toggleGuides(): void;
  toggleGuidesLocked(): void;
  addGuide(axis: 'x' | 'y', pos: number): void;
  moveGuide(index: number, pos: number): void;
  removeGuide(index: number): void;
  clearGuides(): void;
  /** Notes, tags and timeline markers (roadmap 15 slice 7). Each edit is one undo step; a patch
   *  field left out is kept, null / '' / [] clears it. `setObjectNotes` targets `ids` or the
   *  selection in the active scope. Markers live on the active scene's timeline (refused inside a
   *  symbol); `addMarker` defaults to the playhead and "Marker N" and returns the new id. */
  setObjectNotes(patch: { notes?: string | null; tags?: string[] | null }, ids?: string[]): void;
  setDocumentNotes(patch: { notes?: string | null; tags?: string[] | null }): void;
  setSceneNotes(sceneId: string, patch: { notes?: string | null; tags?: string[] | null }): void;
  addMarker(time?: number, label?: string): string | null;
  /** Roadmap 15 slice 8: replace the document with `next` as one undo step named `label` (an
   *  agent's edit over the desktop bridge). Selection that no longer resolves is cleared. */
  applyExternalEdit(next: Project, label: string): void;
  updateMarker(id: string, patch: { time?: number; label?: string }): void;
  removeMarker(id: string): void;
  /** Color swatches (roadmap 12). Each edit is one undo step. `addSwatch` defaults to the selected
   *  shape's fill (else grey) and returns the new swatch id. Changing a GLOBAL swatch's colour
   *  recolours every fill/stroke still linked to it. */
  addSwatch(color?: string, opts?: { name?: string; global?: boolean }): string;
  updateSwatch(swatchId: string, patch: SwatchPatch): void;
  removeSwatch(swatchId: string): void;
  moveSwatch(swatchId: string, index: number): void;
  /** Paint the selected (unlocked) shapes/text with the swatch, linking them when it is global. */
  applySwatch(swatchId: string, paint: SwatchPaint): void;
  /** Spray brush (roadmap 12): merge into the spray options (values are clamped). */
  setSprayOptions(patch: Partial<SprayOptions>): void;
  /** Spray along a stroke: one undo step adding a "Spray N" group of symbol instances (or dots).
   *  Returns the group id, or null when nothing was sprayed. */
  sprayStroke(points: { x: number; y: number }[], seed: number): string | null;
  /** Audio lip sync (roadmap 12): key `instanceId`'s time remap so it shows its symbol's mouth pose
   *  for each frame's loudness (`levels`, one per frame from `startTime`). One undo step; returns the
   *  pose count used, or 0 (with a toast) when it can't. With `vowels` (one per frame, from
   *  frameVowels) the poses follow mouth SHAPES, matched by the symbol's frame labels. */
  applyLipSync(instanceId: string, input: { levels: number[]; startTime: number; sensitivity?: number; minHold?: number; vowels?: VoicedViseme[] }): number;
  /** Library folders (roadmap 11). Each edit is one undo step. Returns the new folder's id. */
  createLibraryFolder(name?: string, parentId?: string | null): string;
  renameLibraryFolder(folderId: string, name: string): void;
  /** Its items and sub-folders move up to its parent. */
  deleteLibraryFolder(folderId: string): void;
  /** Move library items and/or folders into `folderId` (null = library root). */
  moveToLibraryFolder(ids: string[], folderId: string | null): void;
  toggleFrame(): void;
  toggleGraphEditor(): void;
  toggleHistoryPanel(): void;
  /** Workspaces (roadmap 20): replace the layout (normalized), show / hide / move / nudge a
   *  panel, resize a column or the Timeline, back to the default. */
  setWorkspace(layout: unknown): void;
  togglePanel(id: PanelId, visible?: boolean): void;
  movePanel(id: SidePanelId, column: WorkspaceColumn, index?: number): void;
  nudgePanel(id: SidePanelId, by: -1 | 1): void;
  resizeWorkspace(key: 'leftWidth' | 'rightWidth' | 'timelineHeight', px: number): void;
  resetWorkspace(): void;
  /** Workspaces slice 2: apply a built-in layout (WORKSPACE_PRESETS id; unknown ids do nothing). */
  applyWorkspacePreset(id: string): void;
  /** Save the current layout under a name (same name, case ignored, is replaced). */
  saveWorkspaceAs(name: string): void;
  applySavedWorkspace(name: string): void;
  deleteSavedWorkspace(name: string): void;
  /** Replace the saved list (normalized), e.g. from browser storage. */
  setSavedWorkspaces(list: unknown): void;
  /** Set the timeline zoom (clamped to TIMELINE_ZOOM_MIN..MAX). */
  setTimelineZoom(zoom: number): void;
  /** Step the timeline zoom along TIMELINE_ZOOM_STEPS (1 = in, -1 = out). */
  stepTimelineZoom(direction: 1 | -1): void;
  stepFrame(direction: 1 | -1): void;
  setTheme(theme: Theme): void;
  setZoom(zoom: number): void;
  setPan(pan: { x: number; y: number }): void;
  setActiveTool(tool: ToolMode): void;
  setPolygonSides(n: number): void;
  setStarPoints(n: number): void;
  setStarInnerRatio(r: number): void;
  setPrimitiveCornerRadius(n: number): void;
  setBrushSize(n: number): void;
  setBrushSmoothing(r: number): void;
  setBrushTaperIn(n: number): void;
  /** Deco fill (roadmap 20): fill the artboard, or the selected object (its box; a drawing's own
   *  outline), with a grid / brick of tiles or a growing vine, as one group and one undo step.
   *  Returns how many copies it placed (0 = nothing fitted, with a toast). */
  decoFill(opts: DecoFillRequest): number;
  /** Symmetry brush (roadmap 20): change the mode, copies, mirror angle or centre. */
  setBrushSymmetry(patch: Partial<BrushSymmetry>): void;
  /** Add several brush strokes (stage-space outlines + style) in ONE commit, grouped as
   *  `groupName` when there is more than one (the Symmetry brush's copies). Selects the result. */
  addBrushStrokes(strokes: { rings: PathData[]; style: Partial<VectorStyle> }[], groupName?: string): void;
  setBrushTaperOut(n: number): void;
  setBrushUsePressure(b: boolean): void;
  /** Brush library (roadmap 18). */
  setBrushPressureSensitivity(n: number): void;
  /** Load a built-in or saved brush (by id or name) into the Brush tool's options; false if unknown. */
  pickBrush(idOrName: string): boolean;
  /** Save the Brush tool's options as a named brush (same name replaces); its id, or null for no name. */
  saveBrush(name: string): string | null;
  deleteBrush(id: string): void;
  setBrushLibrary(brushes: readonly BrushPreset[]): void;
  /** Add the brushes in a pack (same names skipped). Throws on a file that isn't a pack. */
  importBrushPack(json: string): { added: number; skipped: number };
  brushPackJson(): string;
  setPencilMode(mode: PencilMode): void;
  setPencilWidth(n: number): void;
  setPencilColor(color: string): void;
  setBucketColor(color: string): void;
  setInkColor(color: string): void;
  setInkWidth(width: number): void;
  /** Ink Bottle (roadmap 19): give the object the ink colour and width as its stroke (adding
   *  one where it had none). Auto-key writes the colour as a keyframe. One undo step. */
  inkBottleAt(objectId: string): void;
  /** Paint bucket (spec 2026-11-15-paint-bucket-eraser) at a point in the active scene: fill
   *  the closed area there with `bucketColor` (a new shape below the line art), or recolour the
   *  shape whose fill was clicked. One undo step; explains a no-op with a toast. */
  paintBucketAt(x: number, y: number): void;
  setEraserSize(size: number): void;
  setLassoMode(mode: 'freehand' | 'polygon' | 'wand'): void;
  setWandTolerance(n: number): void;
  setWandContiguous(b: boolean): void;
  setWandFill(f: WandFill): void;
  /** Magic Wand (roadmap 18): add the cutout `region` (in the picture's pixels) of image object
   *  `objectId` as a new drawing above it and select it. One undo step. */
  magicWand(objectId: string, region: TracedRegion | null): void;
  /** Camera tool (spec 2026-11-18-camera-tool): give the active view (root or scene) a camera at
   *  the default framing. No-op inside a symbol or when one exists. */
  addCamera(): void;
  /** Set camera axes at the playhead: auto-key on keys them; off, an animated axis still takes a
   *  key and a still axis edits the static framing. Seeds the camera when absent. One undo step. */
  setCameraPose(patch: Partial<CameraPose>): void;
  /** Remove the camera key on `axis` at the playhead (the last key leaves the axis still there). */
  removeCameraKeyframe(axis: CameraAxis): void;
  /** Remove the active view's camera entirely. */
  removeCamera(): void;
  /** Select a camera key on the timeline (clears object and other key selections). */
  selectCameraKeyframe(ref: CameraKeyframeRef | null): void;
  removeSelectedCameraKeyframe(): void;
  /** Easing of the segment into the selected camera key. */
  setSelectedCameraKeyframeEasing(easing: Easing): void;
  /** Camera shake / loop on one axis (null clears both). One undo step. */
  setCameraModifier(axis: CameraAxis, patch: Partial<PropertyModifier> | null): void;
  /** Camera depth (roadmap 16): set (null clears) the depth of the selected objects, or `ids`. */
  setObjectDepth(depth: number | null, ids?: string[]): void;
  /** Attach to camera (roadmap 16): the selected objects, or `ids`, ignore the camera (a HUD). */
  setAttachToCamera(on: boolean, ids?: string[]): void;
  /** Lasso (spec 2026-11-18-lasso): close the loop `points` (active-scene space). With one drawing
   *  selected that the loop partly covers, the looped part is cut into a drawing of its own (one
   *  undo step) and selected. Otherwise everything the loop touches is selected (added to the
   *  selection with `additive`). */
  lassoSelect(points: { x: number; y: number }[], additive: boolean): void;
  /** Blend modes (spec 2026-11-15-blend-modes): set (or with null clear to normal) the blend mode
   *  of `ids` (default: the selection), skipping locked objects. One undo step. */
  setBlendMode(mode: BlendMode | null, ids?: string[]): void;
  /** Property modifiers (spec 2026-11-16-property-modifiers): merge `patch` into the selected
   *  object's modifier on `property` (a key set to undefined removes that part), or remove it with
   *  null. Adding a wiggle to a project whose automatic duration is 0 also gives it a 2 s manual
   *  duration so the wiggle has time to play. One undo step. */
  setPropertyModifier(property: ModifierTarget, patch: Partial<PropertyModifier> | null): void;
  /** Eraser: cut the area a round eraser of `eraserSize` sweeps along `points` (active-scene
   *  space) out of every unlocked vector shape it touches. One undo step. */
  eraseAlong(points: { x: number; y: number }[]): void;
  /** Turn the Distort / Envelope handles on (or off with null). */
  setWarpMode(mode: 'distort' | 'envelope' | 'pins' | null): void;
  /** Asset Warp (roadmap 18): add a pin at a point in the selected drawing's own coordinates. */
  addWarpPinAt(p: { x: number; y: number }): string | null;
  /** Move a pin of the selected drawing (keyed at the playhead when auto-key is on or it is keyed). */
  moveWarpPinTo(pinId: string, p: { x: number; y: number }): void;
  /** Remove a pin of the selected drawing. */
  removeWarpPin(pinId: string): void;
  /** Bake a distort / envelope (in the selected drawing's own coordinates) into its outline: rect,
   *  ellipse, polygon and star become paths. Refusals toast. One undo step. */
  warpSelected(warp: Warp): void;
  /** Bake the selected drawing's 3D rotation into its outline as perspective (spec 2026-11-18-3d-rotation). */
  bakePerspective(distance?: number): void;
  /** Trace Bitmap (spec 2026-11-18-trace-bitmap): replace image object `objectId` with a group of
   *  the traced regions (the adapter decodes pixels and runs `traceBitmap`). */
  traceBitmap(objectId: string, regions: TracedRegion[]): void;
  /** Ask the Inspector to open Trace Bitmap's options for the selected picture (roadmap 11). */
  requestTraceBitmap(): void;
  /** Variable-width stroke (spec 2026-11-18-variable-width): set the selected drawing's width
   *  profile (null or [] clears it). A rect / ellipse becomes a path first. Refusals toast. One
   *  undo step. */
  setWidthProfile(profile: WidthStop[] | null): void;
  /** Art / pattern brush (roadmap 20): draw the selected drawing's stroke with a library symbol
   *  bent along it (null clears). A rect / ellipse becomes a path first. Refusals toast. One undo
   *  step. */
  setStrokeBrush(brush: StrokeBrush | null): void;
  setPenDrafting(drafting: boolean): void;
  requestCancelPen(): void;
  correspondenceEditing: boolean;
  enterCorrespondenceEdit(): void;
  exitCorrespondenceEdit(): void;
  setCorrespondenceLink(aIndex: number, bIndex: number): void;

  /** Shape Builder mode (art-tools #7): a transient, FROZEN snapshot of the operand ids active
   *  when the mode was entered (the `correspondenceEditing` precedent — a mode flag, not a tool).
   *  null = inactive. Selection is left untouched while active; gestures (merge/punch) target
   *  these frozen ids, splicing them as objects are consumed/removed. */
  shapeBuilder: { ids: string[] } | null;
  /** Enter Shape Builder with the current selection frozen as operands. No-op (+ error toast)
   *  unless `2..6` selected objects are ALL eligible (see `isShapeBuilderEligible`). */
  enterShapeBuilder(): void;
  /** Exit Shape Builder (Escape / toggle / auto-exit-under-2 after a merge). No-op if inactive. */
  exitShapeBuilder(): void;
  /** Union exactly `contributorIds` (a subset of the frozen `shapeBuilder.ids`) via the engine's
   *  `booleanOp` at the current playhead — the SAME destructive post-processing `booleanOp`
   *  itself uses (factored into `applyBooleanResult`), but does NOT touch `selectedObjectIds`
   *  (mode gestures target the frozen ids, not the live selection). The merged result's id
   *  replaces its contributors in `shapeBuilder.ids`; auto-exits when fewer than 2 remain.
   *  No-op below 2 contributors (nothing to merge) or while the mode is inactive. ONE commit. */
  shapeBuilderMerge(contributorIds: string[]): void;
  /** Punch `regionRings` (world-space, matching `objectToWorldPolygon`'s convention for the
   *  active scope) out of EVERY object named by `contributorIds`: per-contributor
   *  `pc.difference`, written back in the contributor's own local frame. A contributor left with
   *  no geometry is removed (from the project AND from `shapeBuilder.ids`); a surviving
   *  contributor's trim/dashOffsetTrack are dropped (re-parameterized path — one shared info
   *  toast for the whole gesture) and any stamped-primitive spec detaches. No-op while the mode
   *  is inactive. ONE commit for the whole gesture. */
  shapeBuilderPunch(regionRings: PathData[], contributorIds: string[]): void;

  // --- toasts ---
  pushToast(kind: Toast['kind'], message: string, action?: ToastAction): void;
  dismissToast(id: string): void;
}

/** A slice creator gets the store's `set`/`get` and returns its slice of `EditorState`.
 *  Every slice's `get` returns the WHOLE state, so a slice may call another slice's action. */
export type StoreSet = StoreApi<EditorState>['setState'];
export type StoreGet = StoreApi<EditorState>['getState'];
export type SliceCreator<K extends keyof EditorState> = (set: StoreSet, get: StoreGet) => Pick<EditorState, K>;

/** A state patch that clears every keyframe-selection kind. Spread into a `set({...})` before
 *  re-setting the one field being selected, so the 7 keyframe selections stay mutually exclusive.
 *  Replaces the 7 hand-written "null the other six" blocks the select actions used to repeat.
 *  INVARIANT: because every select action spreads this first, at most one keyframe-selection field
 *  is ever truthy. @savig/ui-core view-models rely on this — they discriminate on a derived
 *  `keyframe.kind` instead of checking each raw field; keep this mutual exclusivity if you change
 *  the select actions, or those discriminated guards can silently disagree with the raw fields. */
export const NO_KEYFRAME_SELECTION: Pick<
  EditorState,
  | 'selectedKeyframe'
  | 'selectedShapeKeyframe'
  | 'selectedColorKeyframe'
  | 'selectedGradientKeyframe'
  | 'selectedDashKeyframe'
  | 'selectedTrimKeyframe'
  | 'selectedRemapKeyframe'
  | 'selectedProgressKeyframe'
  | 'selectedFilterKeyframe'
  | 'selectedCameraKeyframe'
  | 'keySelection'
> = {
  selectedKeyframe: null,
  selectedShapeKeyframe: null,
  selectedColorKeyframe: null,
  selectedGradientKeyframe: null,
  selectedDashKeyframe: null,
  selectedTrimKeyframe: null,
  selectedRemapKeyframe: null,
  selectedProgressKeyframe: null,
  selectedFilterKeyframe: null,
  selectedCameraKeyframe: null,
  keySelection: null,
};

export const PATH_DEFAULT_STYLE: VectorStyle = { fill: 'none', stroke: '#000000', strokeWidth: 2 };

// Per-project UI state reset on newProject/setProject (spread below). Do NOT add the
// persistent preferences (theme/onionSkin/snapEnabled/clipboard) here — they live in the
// create body and must SURVIVE newProject; adding one here would also shadow its initial
// value because this object is spread after them.
// Tools usable INSIDE a symbol in edit mode: select + the geometry-create tools + node + motion
// (each tool's edit actions are now routed to the active scene — author-in-symbol phases). (phase 2/8)
export const SYMBOL_EDIT_TOOLS: ReadonlySet<ToolMode> = new Set([
  'select', 'rect', 'ellipse', 'polygon', 'star', 'line', 'pen', 'brush', 'node', 'motion', 'scissors', 'text', 'bone', 'bucket', 'inkBottle', 'eraser', 'width', 'lasso', 'rotate3d', 'pencil', 'rotateView', 'timeScrub',
]);

export const TRANSIENT_DEFAULTS = {
  binaries: {} as Record<string, Uint8Array>,
  multiFrame: null as { first: number; last: number } | null,
  playRange: null as { first: number; last: number } | null,
  textEdit: null as { objectId: string; start: number; end: number } | null,
  selectedObjectId: null as string | null,
  selectedObjectIds: [] as string[],
  editPath: [] as string[],
  buttonPreviewState: null as ButtonState | null,
  traceBitmapRequest: 0,
  keySelection: null as KeySelection | null,
  selectedSceneId: null as string | null,
  selectedAudioTrackId: null as string | null,
  selectedAudioClipId: null as string | null,
  selectedNodeIndex: null as number | null,
  selectedNodeRing: 0,
  selectedKeyframe: null as KeyframeRef | null,
  selectedShapeKeyframe: null as ShapeKeyframeRef | null,
  selectedColorKeyframe: null as ColorKeyframeRef | null,
  selectedGradientKeyframe: null as GradientKeyframeRef | null,
  selectedDashKeyframe: null as DashKeyframeRef | null,
  selectedTrimKeyframe: null as TrimKeyframeRef | null,
  selectedRemapKeyframe: null as RemapKeyframeRef | null,
  selectedProgressKeyframe: null as ProgressKeyframeRef | null,
  selectedFilterKeyframe: null as FilterKeyframeRef | null,
  selectedCameraKeyframe: null as CameraKeyframeRef | null,
  time: 0,
  playing: false,
  autoKey: true,
  zoom: 1,
  pan: { x: 0, y: 0 },
  viewRotation: 0,
  activeTool: 'select' as ToolMode,
  polygonSides: 5,
  starPoints: 5,
  starInnerRatio: 0.5,
  primitiveCornerRadius: 0,
  brushSize: 4,
  brushSmoothing: 0.5,
  brushTaperIn: 0,
  brushTaperOut: 0,
  brushUsePressure: false,
  brushSymmetry: { mode: 'off', copies: 6, angle: 90, cx: null, cy: null } as BrushSymmetry,
  brushPressureSensitivity: 1,
  pencilMode: 'smooth' as PencilMode,
  pencilWidth: 2,
  pencilColor: '#000000',
  bucketColor: '#ff9933',
  inkColor: '#000000',
  inkWidth: 2,
  motionClipboard: null as MotionClip | null,
  eraserSize: 20,
  lassoMode: 'freehand' as 'freehand' | 'polygon' | 'wand',
  wandTolerance: 15,
  wandContiguous: true,
  wandFill: 'picture' as WandFill,
  spray: DEFAULT_SPRAY_OPTIONS,
  warpMode: null as 'distort' | 'envelope' | 'pins' | null,
  weightPaint: null as WeightPaintState | null,
  penDrafting: false,
  correspondenceEditing: false,
  shapeBuilder: null as { ids: string[] } | null,
  cancelPenRequested: 0,
  toasts: [] as Toast[],
  previewMode: false,
  masterPreview: false,
  // cloudUser is NOT here — it's a live session identity, not per-project UI state. Opening a
  // different project (local file or another cloud project) must not sign the user out of the
  // cloud account; it lives with the other persistent prefs in store.ts (theme/clipboard/...).
  // cloudProjectId/cloudUpdatedAt DO belong here: a freshly opened/new project isn't linked to
  // any cloud row until explicitly saved or opened (openCloudProjectFlow re-sets the link right
  // after setProject via setCloudLink).
  cloudProjectId: null as string | null,
  cloudUpdatedAt: null as string | null,
  documentFile: null as DocumentFile | null,
  savedProject: null as Project | null,
};

// ---------------------------------------------------------------------------
// Pure project/scene helpers shared by the slices.
// ---------------------------------------------------------------------------

export function replaceObject(project: Project, next: SceneObject): Project {
  return { ...project, objects: project.objects.map((o) => (o.id === next.id ? next : o)) };
}

/** Find `objectId` WHEREVER it lives: root `project.objects`, or any `scenes[i].objects` — NOT
 *  gated on the currently active scene/symbol (unlike `selectActiveObjects`). Used by the M9
 *  interactivity slice, where a behavior's target object may be authored on a scene that isn't
 *  the one currently being edited. Symbol-internal objects are out of scope (behaviors target
 *  top-level/scene objects only). */
export function findObjectAnywhere(project: Project, objectId: string): SceneObject | undefined {
  const root = project.objects.find((o) => o.id === objectId);
  if (root) return root;
  for (const sc of project.scenes ?? []) {
    const o = sc.objects.find((x) => x.id === objectId);
    if (o) return o;
  }
  return undefined;
}

/** Replace `objectId` WHEREVER it lives (root `objects[]` or a scene's `objects[]`) via `map`.
 *  Returns the ORIGINAL `project` reference (no-op) when the id resolves nowhere — callers use
 *  `=== project` to detect "not found" and skip the commit. Read dual of `findObjectAnywhere`. */
export function updateObjectAnywhere(
  project: Project,
  objectId: string,
  map: (obj: SceneObject) => SceneObject,
): Project {
  if (project.objects.some((o) => o.id === objectId)) {
    return { ...project, objects: project.objects.map((o) => (o.id === objectId ? map(o) : o)) };
  }
  const scenes = project.scenes;
  if (scenes) {
    const idx = scenes.findIndex((sc) => sc.objects.some((o) => o.id === objectId));
    if (idx >= 0) {
      return {
        ...project,
        scenes: scenes.map((sc, i) => (i === idx ? { ...sc, objects: sc.objects.map((o) => (o.id === objectId ? map(o) : o)) } : sc)),
      };
    }
  }
  return project;
}

/** The active scene's objects[] for a scope: the entered symbol's objects (symbol wins), else the
 *  selected scene's objects (multi-scene), else root project.objects. Read dual of writeSceneObjects. */
export function sceneObjectsOf(project: Project, scope: SceneScope): SceneObject[] {
  if (scope.assetId) {
    const a = project.assets.find((x) => x.id === scope.assetId);
    if (a && a.kind === 'symbol') return a.objects;
  }
  if (scope.sceneId && project.scenes) {
    const sc = project.scenes.find((x) => x.id === scope.sceneId);
    if (sc) return sc.objects;
  }
  return project.objects;
}

/** Apply `map` to the active scene's objects[] in place within the project (symbol > scene > root).
 *  The single write seam; all scene-aware writers compose it. */
export function writeSceneObjects(
  project: Project,
  scope: SceneScope,
  map: (objects: SceneObject[]) => SceneObject[],
): Project {
  if (scope.assetId) {
    const a = project.assets.find((x) => x.id === scope.assetId);
    if (a && a.kind === 'symbol') {
      return {
        ...project,
        assets: project.assets.map((x) =>
          x.id === scope.assetId && x.kind === 'symbol' ? { ...x, objects: map(x.objects) } : x,
        ),
      };
    }
  }
  if (scope.sceneId && project.scenes) {
    return {
      ...project,
      scenes: project.scenes.map((sc) => (sc.id === scope.sceneId ? { ...sc, objects: map(sc.objects) } : sc)),
    };
  }
  return { ...project, objects: map(project.objects) };
}

/** The weight brush (roadmap 18): which bone, brush radius in the drawing's px, strength 0..1, mode. */
export interface WeightPaintState {
  boneId: string;
  radius: number;
  strength: number;
  mode: WeightPaintMode;
}

export function withSceneObjects(project: Project, scope: SceneScope, objects: SceneObject[]): Project {
  return writeSceneObjects(project, scope, () => objects);
}

// Append ONE object to the ACTIVE scene (root project.objects, the edited symbol's objects[],
// or the selected scene's objects[] in multi-scene mode). No asset add.
export function appendToScene(project: Project, scope: SceneScope, obj: SceneObject): Project {
  return writeSceneObjects(project, scope, (o) => [...o, obj]);
}

// Replace one object in the ACTIVE scene: root project.objects, the edited symbol's objects[],
// or the selected scene's objects[] in multi-scene mode.
export function replaceObjectInScene(project: Project, scope: SceneScope, next: SceneObject): Project {
  return writeSceneObjects(project, scope, (o) => o.map((x) => (x.id === next.id ? next : x)));
}

// Add a freshly-created asset to the GLOBAL assets[] and its object to the ACTIVE scene (root
// project.objects, or the edited symbol's objects[] when scope.assetId is set). Caller commits +
// sets selection. (author-in-symbol draw, phase 2 — now composes appendToScene)
export function appendObjectToScene(
  project: Project,
  scope: SceneScope,
  asset: Asset,
  obj: SceneObject,
): Project {
  return appendToScene({ ...project, assets: [...project.assets, asset] }, scope, obj);
}

// Top of the stack = above the current max zOrder. Robust to gaps left by deletes
// (object.length would collide with a survivor after a middle object is removed).
export function nextZOrder(objects: SceneObject[]): number {
  return objects.reduce((m, o) => Math.max(m, o.zOrder), -1) + 1;
}

// After an undo/redo, drop a selection pointing at an object that no longer exists
// (e.g. undoing a duplicate/add) so the Inspector doesn't show a dangling selection. Scoped to
// the ACTIVE scene (slice 47 edit-mode): in a symbol, selection ids live in the symbol asset's
// objects, not the root — filtering against root would wrongly wipe a still-valid internal
// selection on every undo/redo. Falls back to root when the active asset is missing.
// Also resets selectedSceneId when a restore (undo of promote/scene-delete) leaves it pointing
// at a gone scene (8b-3), and selectedAudioTrackId when the restore drops its track (undoing an
// addAudioTrack while its lane is selected — the transient mixer selection must not dangle).
export function clearStaleSelection(
  history: History<Project>,
  editPath: string[],
  selectedSceneId: string | null,
  ids: string[],
  selectedAudioTrackId: string | null,
): {
  selectedObjectIds: string[];
  selectedObjectId: string | null;
  selectedSceneId: string | null;
  selectedAudioTrackId: string | null;
} {
  const present = history.present;
  const scenes = present.scenes;
  // A restore (undo of promote/scene-delete) may leave selectedSceneId naming a gone scene.
  const nextSceneId = scenes
    ? scenes.some((sc) => sc.id === selectedSceneId)
      ? selectedSceneId
      : scenes[0]?.id ?? null
    : null;
  const scope: SceneScope = { sceneId: nextSceneId, assetId: editPath.at(-1) ?? null };
  const objects = sceneObjectsOf(present, scope);
  const live = ids.filter((id) => objects.some((o) => o.id === id));
  const nextAudioTrackId =
    selectedAudioTrackId !== null && (present.audioTracks ?? []).some((t) => t.id === selectedAudioTrackId)
      ? selectedAudioTrackId
      : null;
  return {
    selectedObjectIds: live,
    selectedObjectId: live.at(-1) ?? null,
    selectedSceneId: nextSceneId,
    selectedAudioTrackId: nextAudioTrackId,
  };
}

/** Write a transform partial onto an object. A group container with auto-key OFF positions
 *  statically (writes BASE, slice 45b); with auto-key ON it keyframes at the playhead like
 *  any object — an animatable group (slice 45d). The group transform composes onto its
 *  children per frame via the shared computeFrame, so an animated group animates in preview
 *  AND export. Normal objects are already gated on auto-key by the caller (they always
 *  keyframe here). */
export function applyObjectTransform(
  obj: SceneObject,
  partial: Partial<Record<AnimatableProperty, number>>,
  time: number,
  autoKey: boolean,
): SceneObject {
  // Property modifiers: the user set the value they SEE, which includes any wiggle — store it
  // without the wiggle so the wiggle keeps riding on top instead of being baked in twice.
  if (obj.modifiers) {
    const raw: Partial<Record<AnimatableProperty, number>> = {};
    for (const [p, v] of Object.entries(partial) as [AnimatableProperty, number][]) raw[p] = v - wiggleAt(obj, p, time);
    partial = raw;
  }
  if (obj.isGroup && !autoKey) return { ...obj, base: { ...obj.base, ...partial } };
  const tracks = { ...obj.tracks };
  for (const [p, v] of Object.entries(partial) as [AnimatableProperty, number][]) {
    tracks[p] = upsertKeyframe(obj.tracks[p] ?? [], createKeyframe(time, v));
  }
  return { ...obj, tracks };
}

/** The selection ENTITY for `id`: the OUTERMOST ancestor group (clicking any descendant
 *  selects the top-level group, Figma-style), else `id` itself (slice 45e). A frame-by-frame
 *  layer is a barrier: the climb stops at its direct child, so clicking a drawing selects that
 *  drawing (which also targets the layer for F5/F6/F7), not the whole layer. A bone is a barrier
 *  too (bone tool slice 2): each bone and each drawing attached to a bone is its own entity, so a
 *  click picks the forearm or the hand, not the whole armature. */
export function resolveToEntity(objects: SceneObject[], id: string): string {
  let top = id;
  let cur = objects.find((o) => o.id === id);
  const seen = new Set<string>();
  while (cur?.parentId && !seen.has(cur.parentId)) {
    seen.add(cur.parentId); // cycle guard
    const p = objects.find((o) => o.id === cur!.parentId && o.isGroup);
    if (!p || p.frames || isBone(p)) break;
    top = p.id;
    cur = p;
  }
  return top;
}

/** Unique union of each id resolved to its selection entity (group-or-self, order-stable). */
export function expandToGroups(objects: SceneObject[], ids: string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const e = resolveToEntity(objects, id);
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

/** Effective-lock cascade over a scene's objects: an object is locked if it OR any ancestor
 *  group is locked (slice lock-cascade). Builds the id map once per call — callers in hot
 *  loops should build the Map themselves and call isLockedInTree directly. */
export function lockedInScene(objects: SceneObject[], obj: SceneObject): boolean {
  return isLockedInTree(obj, new Map(objects.map((o) => [o.id, o])));
}

/** True when `obj` is eligible for the repeater (art-tools #3): a plain leaf, not a group
 *  container and not a symbol instance (mirrors the inspector VM's `isInstance` derivation via
 *  `isSymbolInstance`). Any vector/text/svg leaf qualifies. */
export function canRepeat(obj: SceneObject, assets: Asset[]): boolean {
  return !obj.isGroup && !isSymbolInstance(obj, assets);
}

// obj.tracks, minus the five primitive-param keys (PRIMITIVE_PROPERTIES + 'cornerRadius'). Used
// on any node-edit/geometry-replace detach: an orphaned primitive track would silently inflate
// computeProjectDuration once the spec that sampling regenerates from is gone. Shared by
// setPathData's primitive-detach (store.ts) and shapeBuilderPunch's per-contributor write-back
// (groupSymbolSlice.ts) — moved here (from store.ts) so both can import it without a cycle.
export const PRIMITIVE_TRACK_KEYS: readonly (keyof SceneObject['tracks'])[] = [...PRIMITIVE_PROPERTIES, 'cornerRadius'];

export function omitPrimitiveTracks(tracks: SceneObject['tracks']): SceneObject['tracks'] {
  const rest = { ...tracks };
  for (const key of PRIMITIVE_TRACK_KEYS) delete rest[key];
  return rest;
}

// obj minus trim/dashOffsetTrack — a re-parameterizing path edit (scissors cut, Shape Builder
// punch) invalidates normalized trim/dash fractions (they'd silently point at a different arc);
// dropping is honest. Destructuring-exclusion keeps the result's serialized JSON byte-clean — the
// omitted keys are simply absent, never present-with-undefined. Moved here (from store.ts, the
// cutSelectedPathAt precedent) so groupSymbolSlice.ts can share it too.
export function dropTrimAndDash({ trim: _trim, dashOffsetTrack: _dashOffsetTrack, ...rest }: SceneObject): SceneObject {
  return rest;
}

/** Shape Builder eligibility (art-tools #7 design decision 2): a plain, CLOSED vector-leaf
 *  shape — none of group / symbol-instance / svg / text (all excluded together by requiring
 *  `asset.kind === 'vector'` — an instance's assetId points at a `kind: 'symbol'` asset) /
 *  live-boolean-result (`obj.boolean`) / boolean-OPERAND (named by another object's
 *  `boolean.operandIds`) / morphing (`shapeTrack`) / `repeat` / lock-cascaded. A `path` shape
 *  must have a CLOSED primary ring (design decision 8 — punch/region math is FILL geometry); a
 *  `rect`/`ellipse` is always closed. Cheap (flag reads only, no geometry/pc) — mirrored by
 *  ui-core's `canShapeBuilder` predicate (same function, imported from here) and the store's own
 *  `enterShapeBuilder` gate, so the two never drift. */
export function isShapeBuilderEligible(
  obj: SceneObject,
  project: Project,
  activeObjects: SceneObject[],
  lockById: Map<string, SceneObject>,
): boolean {
  if (obj.isGroup) return false;
  if (isLockedInTree(obj, lockById)) return false;
  if (obj.shapeTrack && obj.shapeTrack.length > 0) return false;
  if (obj.repeat) return false;
  if (obj.boolean) return false;
  if (activeObjects.some((x) => x.boolean?.operandIds.includes(obj.id))) return false;
  const asset = project.assets.find((a) => a.id === obj.assetId);
  if (!asset || asset.kind !== 'vector') return false;
  if (asset.shapeType === 'path' && !asset.path?.closed) return false;
  return true;
}

/** Blend eligibility (art-tools #9): a plain vector-leaf PATH object — none of group /
 *  symbol-instance / svg / text (all excluded together by requiring `asset.kind === 'vector' &&
 *  asset.shapeType === 'path'` — an instance's assetId points at a `kind: 'symbol'` asset, same
 *  convention as `isShapeBuilderEligible`) / live-boolean-result (`obj.boolean`) /
 *  boolean-OPERAND (named by another object's `boolean.operandIds`) / `repeat` / morphing
 *  (`shapeTrack`) / a `compoundRings` path (blend is single-ring — the cutPath/outline "release
 *  compound shapes before..." precedent) / an empty static path. LOCK is checked FIRST — before
 *  any asset/target check — per the mutating-action rule (a blend, like a delete or duplicate,
 *  must never let a locked object slip through even via a cheaper early-exit ordering). A
 *  GROUPED leaf (`obj.parentId` set) IS allowed: blend doesn't touch group membership, it only
 *  produces new sibling objects at the scope root (outlineStroke's identity-preserved precedent,
 *  not scissors' group-atomic block). Cheap (flag reads only, no geometry) — mirrored by
 *  ui-core's `canBlend` predicate (same function, imported from here) and the store's own
 *  `blendSelected` gate, so the two never drift. */
export function isBlendEligible(
  obj: SceneObject,
  project: Project,
  activeObjects: SceneObject[],
  lockById: Map<string, SceneObject>,
): boolean {
  if (isLockedInTree(obj, lockById)) return false;
  if (obj.isGroup) return false;
  if (obj.boolean) return false;
  if (activeObjects.some((x) => x.boolean?.operandIds.includes(obj.id))) return false;
  if (obj.repeat) return false;
  if (obj.shapeTrack && obj.shapeTrack.length > 0) return false;
  const asset = project.assets.find((a) => a.id === obj.assetId);
  if (!asset || asset.kind !== 'vector' || asset.shapeType !== 'path') return false;
  if (!asset.path || asset.path.nodes.length === 0) return false;
  if (asset.compoundRings && asset.compoundRings.length > 0) return false;
  return true;
}

/** The active scene's artboard dims: the edited symbol's intrinsic width/height in edit mode,
 *  else the root artboard (meta). Lets center/edge-align target the right frame inside a symbol. */
export function activeSceneDims(s: EditorState): { width: number; height: number } {
  const sym = selectActiveSymbolAsset(s);
  if (sym) return { width: sym.width, height: sym.height };
  return { width: s.history.present.meta.width, height: s.history.present.meta.height };
}

/** Gather align/distribute items for the selected MOVABLE objects (locked/hidden excluded
 *  from both the reference bbox and the writes) at the frame-snapped time, then run `fn`.
 *  Sampling at the same snapped time setObjectsTransforms writes to keeps deltas exact. */
export function alignItemsUpdates(
  s: EditorState,
  fn: (items: AlignItem[]) => { id: string; x?: number; y?: number }[],
): { id: string; x?: number; y?: number }[] {
  if (!s.autoKey) return [];
  const project = s.history.present;
  const time = snapToFrame(s.time, project.meta.fps);
  // Read the ACTIVE scene (root objects, or the edited symbol's objects[] in edit mode) so
  // align/distribute work INSIDE a symbol; assets are global. The write path (setObjectsTransforms)
  // is already active-scene-aware.
  const objects = selectActiveObjects(s);
  const lockById = new Map(objects.map((o) => [o.id, o]));
  const items: AlignItem[] = [];
  for (const id of s.selectedObjectIds) {
    const o = objects.find((x) => x.id === id);
    if (!o || isLockedInTree(o, lockById) || o.hidden) continue;
    const a = objectAABB(o, project.assets.find((as) => as.id === o.assetId), time);
    if (!a) continue;
    const st = sampleObject(o, time);
    items.push({ id, aabb: a, x: st.x, y: st.y });
  }
  return fn(items);
}

// The selected object's vector asset, but only when it is a path. Used by the
// node-edit actions, which mutate the path stored on the asset.
export function selectedPathCtx(get: () => EditorState): { obj: SceneObject; asset: VectorAsset } | null {
  const s = get();
  const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId); // active scene (root or edited symbol)
  if (!obj) return null;
  const asset = s.history.present.assets.find((a) => a.id === obj.assetId); // assets are global
  if (!asset || asset.kind !== 'vector' || asset.shapeType !== 'path') return null;
  return { obj, asset };
}

export type { AABB };
