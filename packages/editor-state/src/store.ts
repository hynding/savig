import { createStore } from 'zustand/vanilla';
import { autoBakeDrivers, autoBakeSprings, autoBakeTextBreaks, autoRebakeTweens } from './autoRebake';
import { DEFAULT_WORKSPACE } from './workspace';
import { currentHistoryLabel, currentHistoryStep, recordHistoryStep, labelActions, DEFAULT_HISTORY_LABEL } from './historyLabels';
import {
  createProject,
  libraryClosure,
  createHistory,
  pushHistory,
  createSceneObject,
  createVectorAsset,
  createTextAsset,
  duplicateObject,
  releaseFollows,
  followsAnyOf,
  followsInChain,
  stageDeltaToParentSpace,
  ancestorLinks,
  collectReferencedAssetIds,
  reorderObjects,
  moveObjectToTarget as moveObjectToTargetPure,
  createKeyframe,
  DEFAULT_TRANSFORM,
  snapToFrame,
  upsertKeyframe,
  removeKeyframeAt,
  sampleObject,
  samplePath,
  upsertShapeKeyframe,
  removeShapeKeyframeAt,
  upsertColorKeyframe,
  removeColorKeyframeAt,
  upsertGradientKeyframe,
  removeGradientKeyframeAt,
  newId,
  createGroupObject,
  buildDecoFill,
  insidePairRings,
  objectToWorldPolygon,
  undo as undoHistory,
  redo as redoHistory,
  jumpHistory,
} from '@savig/engine';
import { defaultScale9, normalizeScale9, pencilStroke, type Scale9Grid } from '@savig/engine';
import { canWiggle, isModifierTarget, isTextAnimator, TEXT_ANIMATOR_PRESETS, withModifier, computeProjectDuration, type TextAnimator } from '@savig/engine';
import { applyMotionPreset, findMotionPreset, presetFromObject, mergePresets, readPresetPack, createPresetPack, interpolate, splitEasing, type Keyframe as ScalarKeyframe } from '@savig/engine';
import { applyEraser, applyLassoCut, lassoArea, lassoTouchesBox, isExposedAt, isRenderHidden, applyPaintBucket, applyWarp, applyPerspective, applyTrace, applyWidthProfile, applyStrokeBrush, isBlendMode, isBoxAsset, withoutFrameKey, pathBounds, pathBoundsRings, identityCorrespondence, primitivePathFromSpec, symbolContains, isLockedInTree, symbolEffectiveDuration, normalizeTrim, normalizeRepeat, TRIM_TRACK_KEYS, REPEAT_DEFAULTS, cutPath, computeOutlineStrokeEffect, computeBlendSteps, materializeBlendStep } from '@savig/engine';
import type {
  History,
  AnimatableProperty,
  Asset,
  PrimitiveSpec,
  Easing,
  PathData,
  Project,
  RepeatSpec,
  SceneObject,
  SymbolTiming,
  SymbolAsset,
  ShapeKeyframe,
  TextAsset,
  TrimPath,
  VectorAsset,
  VectorStyle,
} from '@savig/engine';
import { deleteNodeAt, insertNodeAt, toggleSmooth, joinHandle, spliceNodeEasings, spliceCorrespondence } from '@savig/interaction';
import { entityAABB, objectAABB, groupBBox, isSymbolInstance, sceneContentAABB, type AABB } from '@savig/interaction';
import { getStageCursor } from '@savig/interaction';
import { breakApart as breakApartObjects, distributeToLayers as distributeObjects, textOutlineKey } from '@savig/interaction';
import { computeAlign, computeAlignToFrame, computeDistribute, computeDistributeSpacing, computeDistributeCenters, computeCenterOnFrame } from '@savig/interaction';
import { selectEditablePath, selectEditedShapeKeyframe, selectActiveObjects, selectEditableRings, selectActiveRingPath, selectActiveScope, selectActiveSymbolAsset, selectTargetFrameLayer, selectActiveAssetId, selectActiveSceneCamera, selectActiveSceneId } from './selectors';
import {
  KF_EPS,
  DUP_OFFSET,
  PATH_DEFAULT_STYLE,
  TRANSIENT_DEFAULTS,
  DEFAULT_FIND_STATE,
  NO_KEYFRAME_SELECTION,
  replaceObjectInScene,
  sceneObjectsOf,
  appendToScene,
  appendObjectToScene,
  withSceneObjects,
  nextZOrder,
  clearStaleSelection,
  applyObjectTransform,
  lockedInScene,
  canRepeat,
  activeSceneDims,
  alignItemsUpdates,
  selectedPathCtx,
  omitPrimitiveTracks,
  dropTrimAndDash,
  isBlendEligible,
} from './store-internals';
import type { EditorState, KeyframeClip, KeysClip } from './store-internals';
import { createTransportPrefsSlice } from './slices/transportPrefsSlice';
import { createGroupSymbolSlice } from './slices/groupSymbolSlice';
import { createScenesSlice } from './slices/scenesSlice';
import { createAudioSlice } from './slices/audioSlice';
import { createInteractionsSlice } from './slices/interactionsSlice';
import { createCloudSlice } from './slices/cloudSlice';
import { createFrameLayerSlice, placeInTargetFrameKey } from './slices/frameLayerSlice';
import { createMaskSlice } from './slices/maskSlice';
import { createButtonSlice } from './slices/buttonSlice';
import { createKeySelectionSlice } from './slices/keySelectionSlice';
import { createGuidesSlice } from './slices/guidesSlice';
import { createNotesSlice } from './slices/notesSlice';
import { createLibraryFolderSlice } from './slices/libraryFolderSlice';
import { createSwatchSlice } from './slices/swatchSlice';
import { createSpraySlice } from './slices/spraySlice';
import { createLipSyncSlice } from './slices/lipSyncSlice';
import { createDriverSlice } from './slices/driverSlice';
import { createTextEditSlice } from './slices/textEditSlice';
import { createFindSlice } from './slices/findSlice';
import { createOutlineSlice } from './slices/outlineSlice';
import { createUserCommandsSlice } from './slices/userCommandsSlice';
import { createFilterSlice } from './slices/filterSlice';
import { createFilterPresetSlice } from './slices/filterPresetSlice';
import { createPublishSlice } from './slices/publishSlice';
import { createEaseSlice } from './slices/easeSlice';
import { createBitmapFillSlice } from './slices/bitmapFillSlice';
import { createDocumentTabsSlice } from './slices/documentTabsSlice';
import { createMagicWandSlice } from './slices/magicWandSlice';
import { createPinWarpSlice } from './slices/pinWarpSlice';
import { createWeightPaintSlice } from './slices/weightPaintSlice';
import { createBrushLibrarySlice } from './slices/brushLibrarySlice';
import { createLibrarySlice } from './slices/librarySlice';
import { createShapeModifySlice } from './slices/shapeModifySlice';
import { createMotionClipSlice } from './slices/motionClipSlice';
import { createPlayRangeSlice } from './slices/playRangeSlice';
import { createA11ySlice } from './slices/a11ySlice';
import { createCaptionsSlice } from './slices/captionsSlice';
import { createBoneSlice } from './slices/boneSlice';
import { createCameraSlice, retimeCameraKey, withActiveCamera } from './slices/cameraSlice';

// Re-export the store's public types so existing consumers keep importing them from './store'.
export type {
  EditorState,
  Theme,
  ToolMode,
  KeyframeRef,
  ShapeKeyframeRef,
  ColorKeyframeRef,
  GradientKeyframeRef,
  DashKeyframeRef,
  TrimKeyframeRef,
  ProgressKeyframeRef,
  RemapKeyframeRef,
  KeyframeClip,
  Toast,
} from './store-internals';

// Style to paste onto a TRIMMED target: everything except the dash fields (trim owns the dash
// channel). Destructuring-exclusion (vs. delete / assigning undefined) keeps the result's
// serialized JSON byte-clean — the omitted keys are simply absent, never present-with-undefined.
function omitDashFields({
  strokeDasharray: _strokeDasharray,
  strokeDashoffset: _strokeDashoffset,
  ...rest
}: VectorStyle): VectorStyle {
  return rest;
}

// dropTrimAndDash / omitPrimitiveTracks: moved to ./store-internals (shared with
// groupSymbolSlice.ts's shapeBuilderPunch — see the import above); no behavior change.

// Applies `style` to every selected vector object: asset style replaced (dash fields skipped
// when the object has trim — trim owns the dash channel), and the object's paint/dash animation
// tracks cleared so the paste is WYSIWYG. Returns null when nothing applies (no vector targets).
function applyStyleToSelection(s: EditorState, style: VectorStyle): Project | null {
  const project = s.history.present;
  const targets = selectActiveObjects(s).filter((o) => s.selectedObjectIds.includes(o.id));
  let assets = project.assets;
  const objectUpdates: SceneObject[] = [];
  for (const obj of targets) {
    const asset = assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector') continue;
    const cloned = structuredClone(style);
    // A width profile only draws on a path (spec 2026-11-18-variable-width).
    if (asset.shapeType !== 'path') delete cloned.widthProfile;
    const next: VectorStyle = obj.trim ? omitDashFields(cloned) : cloned;
    assets = assets.map((a) => (a.id === asset.id ? { ...asset, style: next } : a));
    objectUpdates.push({
      ...obj,
      colorTracks: undefined,
      gradientTracks: undefined,
      dashOffsetTrack: undefined,
    });
  }
  if (objectUpdates.length === 0) return null;
  let nextProject: Project = { ...project, assets };
  for (const upd of objectUpdates) {
    nextProject = replaceObjectInScene(nextProject, selectActiveScope(s), upd);
  }
  return nextProject;
}

// Builds the style to CAPTURE from `obj`: the static asset style overlaid with whatever paint
// the playhead is currently sampling (colorTracks/gradientTracks/dashOffsetTrack), so Copy
// Style / eyedropper / applyStyleFrom capture the SAMPLED paint the user actually sees on the
// Stage, not a stale static value hidden behind an animation track (capture-at-playhead
// WYSIWYG — final-review fix). Only fields the sample actually carries are overlaid; the
// captured result is a plain static VectorStyle (the clipboard itself stores no time-dependence).
function captureStyle(s: EditorState, obj: SceneObject, asset: VectorAsset): VectorStyle {
  const sample = sampleObject(obj, s.time);
  const overlay: Partial<VectorStyle> = {};
  if (sample.fill !== undefined) overlay.fill = sample.fill;
  if (sample.stroke !== undefined) overlay.stroke = sample.stroke;
  if (sample.fillGradient !== undefined) overlay.fillGradient = sample.fillGradient;
  if (sample.strokeGradient !== undefined) overlay.strokeGradient = sample.strokeGradient;
  if (sample.strokeDashoffset !== undefined) overlay.strokeDashoffset = sample.strokeDashoffset;
  return { ...structuredClone(asset.style), ...overlay };
}

const NEW_DOCUMENT_LABEL = 'New document';
const OPEN_DOCUMENT_LABEL = 'Open document';

// The labels track `history` step for step. A test (or anything else) that sets `history`
// directly can leave them out of step; re-align by padding or trimming, never by failing.
function syncedLabels(s: EditorState): History<string> {
  const { history, historyLabels: labels } = s;
  if (labels && labels.past.length === history.past.length && labels.future.length === history.future.length) return labels;
  const fit = (src: string[] | undefined, n: number, fromEnd: boolean) => {
    const arr = src ?? [];
    if (arr.length >= n) return fromEnd ? arr.slice(arr.length - n) : arr.slice(0, n);
    const pad: string[] = Array(n - arr.length).fill(DEFAULT_HISTORY_LABEL);
    return fromEnd ? [...pad, ...arr] : [...arr, ...pad];
  };
  return {
    past: fit(labels?.past, history.past.length, true),
    present: labels?.present ?? DEFAULT_HISTORY_LABEL,
    future: fit(labels?.future, history.future.length, false),
  };
}

// Every action is wrapped (labelActions) so each commit knows the name of the edit that made it,
// for the History panel (roadmap 13; see ./historyLabels).
const initialProject = createProject();

export const store = createStore<EditorState>((set, get) => labelActions({
  history: createHistory(initialProject),
  historyLabels: createHistory(NEW_DOCUMENT_LABEL),
  theme: 'dark',
  // A persistent view preference (like theme) — survives newProject/setProject.
  onionSkin: false,
  frameThumbnails: false,
  showCaptions: true,
  // Snapping is a persistent editing preference — survives newProject too.
  snapEnabled: true,
  // Snap-to-grid: off by default; 20px lattice. Persistent prefs (survive newProject).
  gridEnabled: false,
  gridSize: 20,
  // Rulers off and guides shown + unlocked by default (Flash). Persistent prefs.
  rulersVisible: false,
  guidesVisible: true,
  guidesLocked: false,
  presetLibrary: [],
  filterPresetLibrary: [],
  brushLibrary: [],
  // Stage frame on by default so the artboard bounds are always visible. A persistent
  // view preference (survives newProject).
  frameEnabled: true,
  // Timeline zoom (1 = 100 px/s). A persistent view preference (survives newProject).
  timelineZoom: 1,
  // Motion editor graph view (a persistent view preference).
  graphEditorOpen: false,
  // History panel collapsed by default (a persistent view preference).
  historyPanelOpen: false,
  workspace: DEFAULT_WORKSPACE,
  savedWorkspaces: [],
  // Find and Replace: the query survives newProject like other panel settings.
  find: DEFAULT_FIND_STATE,
  outline: { open: false, filter: '', hidden: [] },
  keyBindings: {},
  savedCommands: [],
  // The object clipboard also survives newProject (enables cross-project paste). A LIST
  // (slice 39): null or a non-empty array of {object, asset} snapshots.
  clipboard: null as { object: SceneObject; asset?: Asset; deps?: Asset[] }[] | null,
  // The keyframe clipboard also survives newProject (mutually exclusive with `clipboard`).
  keyframeClipboard: null as KeyframeClip | null,
  keysClipboard: null as KeysClip | null,
  // The style clipboard (Copy/Paste Style + eyedropper) also survives newProject.
  styleClipboard: null as VectorStyle | null,
  // The cloud session also survives newProject/setProject — see TRANSIENT_DEFAULTS' comment in
  // store-internals.ts. Only sign-out (setCloudUser(null)) or a page reload clears it.
  cloudUser: null as { id: string; email: string | null } | null,
  ...TRANSIENT_DEFAULTS,
  // The project the store starts with has nothing to lose: no unsaved changes.
  savedProject: initialProject,

  setProject(project, binaries = {}, file) {
    set({
      history: createHistory(project), historyLabels: createHistory(OPEN_DOCUMENT_LABEL), ...TRANSIENT_DEFAULTS, binaries,
      documentFile: file ?? null, savedProject: file ? project : null,
    });
  },
  setDocumentFile(file) {
    set({ documentFile: file });
  },
  markDocumentSaved(file, project) {
    set({ documentFile: file, savedProject: project ?? get().history.present });
  },
  newProject() {
    const project = createProject();
    // A fresh project has nothing to lose, so it starts with no unsaved changes.
    set({ history: createHistory(project), historyLabels: createHistory(NEW_DOCUMENT_LABEL), ...TRANSIENT_DEFAULTS, savedProject: project });
  },
  enterSymbol(assetId) {
    const a = get().history.present.assets.find((x) => x.id === assetId);
    if (!a || a.kind !== 'symbol') return; // only symbols are editable scenes
    set({ editPath: [...get().editPath, assetId], activeTool: 'select', buttonPreviewState: null });
    get().selectObject(null); // selection ids are scene-local
  },
  exitSymbol() {
    if (get().editPath.length === 0) return;
    set({ editPath: get().editPath.slice(0, -1), buttonPreviewState: null });
    get().selectObject(null);
  },
  exitToDepth(depth) {
    if (depth < 0 || depth >= get().editPath.length) return;
    set({ editPath: get().editPath.slice(0, depth), buttonPreviewState: null });
    get().selectObject(null);
  },
  commitActiveScene(nextObjects) {
    const s = get();
    get().commit(withSceneObjects(s.history.present, selectActiveScope(s), nextObjects));
  },
  commit(next) {
    // Derived data follows every edit in the same undo step: shape tweens re-bake when their
    // drawings change (spec 2026-11-14-tween-rebake); bone springs re-simulate (2026-11-14-bone-springs);
    // driven tracks re-bake (2026-12-14-data-drivers).
    const prev = get().history.present;
    set({
      history: pushHistory(get().history, autoBakeSprings(prev, autoRebakeTweens(prev, autoBakeTextBreaks(prev, autoBakeDrivers(prev, next))))),
      historyLabels: pushHistory(syncedLabels(get()), currentHistoryLabel()),
    });
    if (get().history.present !== prev) recordHistoryStep(get().history.present, currentHistoryStep());
  },
  undo() {
    const history = undoHistory(get().history);
    set({ history, historyLabels: undoHistory(syncedLabels(get())), ...clearStaleSelection(history, get().editPath, get().selectedSceneId, get().selectedObjectIds, get().selectedAudioTrackId) });
  },
  redo() {
    const history = redoHistory(get().history);
    set({ history, historyLabels: redoHistory(syncedLabels(get())), ...clearStaleSelection(history, get().editPath, get().selectedSceneId, get().selectedObjectIds, get().selectedAudioTrackId) });
  },
  applyExternalEdit(next, _label) {
    // Roadmap 15 slice 8: an agent's edit arrives as a whole project and becomes ONE named step.
    if (next === get().history.present) return;
    get().commit(next); // labeled by historyLabels (applyExternalEdit -> its label)
    const s = get();
    set(clearStaleSelection(s.history, s.editPath, s.selectedSceneId, s.selectedObjectIds, s.selectedAudioTrackId));
  },
  jumpToHistory(index) {
    const history = jumpHistory(get().history, index);
    if (history === get().history) return;
    set({ history, historyLabels: jumpHistory(syncedLabels(get()), index), ...clearStaleSelection(history, get().editPath, get().selectedSceneId, get().selectedObjectIds, get().selectedAudioTrackId) });
  },

  addAsset(asset, bytes) {
    const project = get().history.present;
    if (!project.assets.some((a) => a.id === asset.id)) {
      get().commit({ ...project, assets: [...project.assets, asset] });
    }
    if (bytes) set({ binaries: { ...get().binaries, [asset.id]: bytes } });
  },
  addObject(assetId, at) {
    const s = get();
    const project = s.history.present;
    const asset = project.assets.find((a) => a.id === assetId);
    if (asset?.kind === 'data') return; // a data table is read by drivers, never drawn
    const anchorX = isBoxAsset(asset) ? asset.width / 2 : 0;
    const anchorY = isBoxAsset(asset) ? asset.height / 2 : 0;
    const active = selectActiveObjects(s);
    const obj = createSceneObject(assetId, {
      name: `${asset?.name ?? 'Object'} ${nextZOrder(active) + 1}`,
      zOrder: nextZOrder(active),
      anchorX,
      anchorY,
      ...(at && isBoxAsset(asset) ? { base: { ...DEFAULT_TRANSFORM, x: at.x - anchorX, y: at.y - anchorY } } : {}),
    });
    // Into the current keyframe when a frame-by-frame layer is targeted (slice 3).
    const scope = selectActiveScope(s);
    const placed = placeInTargetFrameKey(s, project, scope, asset, obj);
    get().commit(appendToScene(placed.project, scope, placed.obj));
    set({ selectedObjectId: obj.id, selectedObjectIds: [obj.id], selectedKeyframe: null });
  },
  duplicateSelected() {
    const s = get();
    let objects = selectActiveObjects(s);
    const scope = selectActiveScope(s);
    let assets = s.history.present.assets;
    // Bulk: duplicate every selected non-locked object in one commit (slice 36). Lock cascades
    // from a parent group, so build the lock map once.
    const dupLockById = new Map(objects.map((o) => [o.id, o]));
    const byId = new Map(objects.map((o) => [o.id, o] as const));
    // Expand the selection to a selected group's DESCENDANTS (recursive) so duplicating a group
    // DEEP-clones its children (relinked below) rather than producing an empty shallow clone.
    const ids = new Set<string>();
    const addWithDescendants = (id: string) => {
      if (ids.has(id)) return;
      const o = byId.get(id);
      if (!o || isLockedInTree(o, dupLockById)) return; // never duplicate a locked subtree
      ids.add(id);
      for (const c of objects) if (c.parentId === id) addWithDescendants(c.id);
    };
    for (const id of s.selectedObjectIds) addWithDescendants(id);
    const sources = [...ids].map((id) => byId.get(id)!);
    if (sources.length === 0) return;
    // Old-id → new-id map so a duplicated group's children relink to the fresh group, not the original.
    const idMap = new Map<string, string>();
    for (const o of sources) idMap.set(o.id, newId());
    const cloneIds: string[] = [];
    for (const obj of sources) {
      const asset = assets.find((a) => a.id === obj.assetId);
      // A duplicate ROOT (parent not also duplicated) gets the offset; a child keeps its
      // group-relative base (the moved root carries it) and relinks parentId via idMap.
      const isRoot = !obj.parentId || !idMap.has(obj.parentId);
      const newParentId = obj.parentId && idMap.has(obj.parentId) ? idMap.get(obj.parentId) : undefined;
      const { object, clonedAsset } = duplicateObject(obj, asset, { objectId: idMap.get(obj.id)!, assetId: newId() }, isRoot ? DUP_OFFSET : 0);
      // A drawing in a frame-by-frame layer duplicates into the same layer + key; any other root
      // leaves its group (existing behaviour) and so must not keep a stale frameKeyId.
      const inFrameLayer = isRoot && !!obj.parentId && !!byId.get(obj.parentId)?.frames;
      let withParent: SceneObject = newParentId !== undefined ? { ...object, parentId: newParentId } : object;
      // Layer parenting: a copy follows the copy of its parent when both were duplicated.
      if (obj.followId && idMap.has(obj.followId)) withParent = { ...withParent, followId: idMap.get(obj.followId)! };
      if (inFrameLayer) withParent = { ...withParent, parentId: obj.parentId };
      else if (isRoot) withParent = withoutFrameKey(withParent);
      const placed = { ...withParent, zOrder: nextZOrder(objects) };
      if (clonedAsset) assets = [...assets, clonedAsset];
      objects = [...objects, placed];
      if (isRoot) cloneIds.push(placed.id); // select duplicate ROOTS only (a group, not its children)
    }
    get().commit(withSceneObjects({ ...s.history.present, assets }, scope, objects));
    get().selectObjects(cloneIds);
  },
  copySelected() {
    const s = get();
    const project = s.history.present;
    // Snapshot EVERY selected object (+ its asset), zOrder-sorted for stable paste
    // stacking (slice 39). Immutable snapshots; clears the keyframe clipboard.
    const objects = selectActiveObjects(s);
    const byId = new Map(objects.map((o) => [o.id, o] as const));
    // Expand the selection to include the DESCENDANTS of any selected group (recursive), so copying
    // a group brings its children along — paste then recreates the group with relinked parentId.
    const ids = new Set<string>();
    const addWithDescendants = (id: string) => {
      if (ids.has(id) || !byId.has(id)) return;
      ids.add(id);
      for (const o of objects) if (o.parentId === id) addWithDescendants(o.id);
    };
    for (const id of s.selectedObjectIds) addWithDescendants(id);
    const entries = [...ids]
      .map((id) => byId.get(id)!)
      .sort((x, y) => x.zOrder - y.zOrder)
      .map((obj) => {
        const asset = project.assets.find((a) => a.id === obj.assetId);
        // What the asset needs from the library (a symbol's nested symbols and pictures, a picture
        // fill): pasting into another document (tab) brings them along (roadmap 18).
        const depIds = new Set(asset ? libraryClosure(project, [asset.id]).filter((id) => id !== asset.id) : []);
        const deps = project.assets.filter((a) => depIds.has(a.id));
        return { object: obj, asset, ...(deps.length ? { deps } : {}) };
      });
    if (entries.length === 0) return; // nothing selected -> leave the clipboard untouched
    set({ clipboard: entries, keyframeClipboard: null, keysClipboard: null });
  },
  cut() {
    get().copySelected();
    get().deleteSelectedObject(); // both bulk; cutting a locked member copies but does not remove it
  },
  paste() {
    const s = get();
    const clip = s.clipboard;
    if (!clip || clip.length === 0) return;
    const scope = selectActiveScope(s);
    const activeAssetId = scope.assetId; // active scene: null at root, symbol id in edit mode (cycle guard)
    let project = s.history.present;
    // Paste-at-cursor: when the pointer is over the Stage, shift the paste so the clipboard's
    // combined bbox CENTRE lands at the cursor (active-scene coords); else the fixed diagonal offset.
    const cursor = getStageCursor();
    let delta: { x: number; y: number } | null = null;
    if (cursor) {
      const time = snapToFrame(s.time, project.meta.fps);
      const boxes = clip.map((e) => objectAABB(e.object, e.asset, time)).filter((a): a is AABB => !!a);
      const bb = groupBBox(boxes);
      if (bb) delta = { x: cursor.x - (bb.minX + bb.maxX) / 2, y: cursor.y - (bb.minY + bb.maxY) / 2 };
    }
    // Old-id → new-id map across ALL clipboard entries, so a copied group's children relink to the
    // freshly-pasted group (not the original). Built up-front; consumed per entry below.
    const idMap = new Map<string, string>();
    for (const entry of clip) idMap.set(entry.object.id, newId());
    const selectIds: string[] = [];
    let pasted = false;
    let skippedCyclic = false;
    for (const entry of clip) {
      // Cycle guard: pasting a symbol INSTANCE into a symbol that it would (transitively) contain
      // authors a cycle — same rejection as placeSymbolInstance/swapSymbol (47d cycle guard #2).
      if (
        activeAssetId &&
        isSymbolInstance(entry.object, project.assets) &&
        (entry.object.assetId === activeAssetId || symbolContains(entry.object.assetId, activeAssetId, project.assets))
      ) {
        skippedCyclic = true;
        continue;
      }
      // A paste ROOT = an entry whose parent isn't also being pasted; only roots get the cursor delta
      // or DUP_OFFSET. A copied child keeps its group-relative base (the moved root carries it) and
      // relinks parentId to the freshly-pasted group via idMap.
      const isRoot = !entry.object.parentId || !idMap.has(entry.object.parentId);
      const offset = isRoot ? (delta ? 0 : DUP_OFFSET) : 0;
      const newParentId = entry.object.parentId && idMap.has(entry.object.parentId) ? idMap.get(entry.object.parentId) : undefined;
      const { object, clonedAsset } = duplicateObject(entry.object, entry.asset, { objectId: idMap.get(entry.object.id)!, assetId: newId() }, offset);
      // Re-attach to the freshly-pasted group; a root stays parent-less (duplicateObject deleted
      // parentId, so leave the property ABSENT rather than setting `undefined`).
      let withParent: SceneObject = newParentId !== undefined ? { ...object, parentId: newParentId } : object;
      // Layer parenting: a pasted follower follows the pasted copy of its parent when both came.
      if (entry.object.followId && idMap.has(entry.object.followId)) withParent = { ...withParent, followId: idMap.get(entry.object.followId)! };
      const placed = delta && isRoot
        ? { ...withParent, zOrder: nextZOrder(sceneObjectsOf(project, scope)), base: { ...withParent.base, x: withParent.base.x + delta.x, y: withParent.base.y + delta.y } }
        : { ...withParent, zOrder: nextZOrder(sceneObjectsOf(project, scope)) };
      // Ensure the referenced asset exists: clonedAsset for a vector asset; otherwise re-add the
      // clipboard's shared/svg/symbol asset if the project no longer has it (cross-project paste).
      let withAssets = project;
      const missing = (entry.deps ?? []).filter((d) => !project.assets.some((a) => a.id === d.id));
      if (missing.length) withAssets = { ...withAssets, assets: [...withAssets.assets, ...missing] };
      if (clonedAsset) withAssets = { ...withAssets, assets: [...withAssets.assets, clonedAsset] };
      else if (entry.asset && !withAssets.assets.some((a) => a.id === placed.assetId)) withAssets = { ...withAssets, assets: [...withAssets.assets, entry.asset] };
      // A paste ROOT lands in the current keyframe when a frame-by-frame layer is targeted (slice
      // 3); otherwise it sheds any frameKeyId it was copied with. A drawing copied from the target
      // layer itself is already in its local space (unless re-centred at the cursor).
      let finalObj: SceneObject = placed;
      if (isRoot) {
        const local = !delta && entry.object.parentId === selectTargetFrameLayer(s)?.id;
        const r = placeInTargetFrameKey(s, withAssets, scope, clonedAsset ?? entry.asset, placed, { local });
        withAssets = r.project;
        finalObj = r.obj;
      }
      project = appendToScene(withAssets, scope, finalObj); // object -> active scene; assets stay global
      pasted = true;
      if (!finalObj.locked && isRoot) selectIds.push(finalObj.id); // select paste ROOTS only (a group, not its children); skip locked (Slice-19)
    }
    if (skippedCyclic) get().pushToast('error', "Can't paste a symbol into itself — skipped.");
    if (!pasted) return; // every entry cyclic-skipped -> no commit (avoid an empty undo step) / no select clobber
    get().commit(project);
    get().selectObjects(selectIds);
  },
  copyKeyframe() {
    const s = get();
    const kfSelected =
      s.selectedKeyframe ||
      s.selectedShapeKeyframe ||
      s.selectedColorKeyframe ||
      s.selectedGradientKeyframe ||
      s.selectedDashKeyframe ||
      s.selectedTrimKeyframe ||
      s.selectedProgressKeyframe ||
      s.selectedRemapKeyframe ||
      s.selectedFilterKeyframe;
    if (!kfSelected) return; // nothing selected -> don't touch either clipboard
    // A keyframe copy always clears the object clipboard (mutual exclusion). Reset the
    // keyframe clipboard too: a stale/unresolvable ref leaves it null -> paste is a no-op.
    set({ clipboard: null, keyframeClipboard: null, keysClipboard: null });
    const find = <K extends { time: number }>(track: K[] | undefined, time: number) =>
      track?.find((k) => Math.abs(k.time - time) < KF_EPS);
    if (s.selectedKeyframe) {
      const r = s.selectedKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.tracks[r.property], r.time);
      if (kf) set({ keyframeClipboard: { kind: 'scalar', objectId: r.objectId, property: r.property, keyframe: kf } });
      return;
    }
    if (s.selectedShapeKeyframe) {
      const r = s.selectedShapeKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.shapeTrack, r.time);
      if (kf) set({ keyframeClipboard: { kind: 'shape', objectId: r.objectId, keyframe: kf } });
      return;
    }
    if (s.selectedColorKeyframe) {
      const r = s.selectedColorKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.colorTracks?.[r.property], r.time);
      if (kf) set({ keyframeClipboard: { kind: 'color', objectId: r.objectId, property: r.property, keyframe: kf } });
      return;
    }
    if (s.selectedGradientKeyframe) {
      const r = s.selectedGradientKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.gradientTracks?.[r.property], r.time);
      if (kf) set({ keyframeClipboard: { kind: 'gradient', objectId: r.objectId, property: r.property, keyframe: kf } });
      return;
    }
    if (s.selectedDashKeyframe) {
      const r = s.selectedDashKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.dashOffsetTrack, r.time);
      if (kf) set({ keyframeClipboard: { kind: 'dash', objectId: r.objectId, keyframe: kf } });
      return;
    }
    if (s.selectedTrimKeyframe) {
      const r = s.selectedTrimKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.trim?.[TRIM_TRACK_KEYS[r.prop]], r.time);
      if (kf) set({ keyframeClipboard: { kind: 'trim', objectId: r.objectId, prop: r.prop, keyframe: kf } });
      return;
    }
    if (s.selectedFilterKeyframe) {
      const r = s.selectedFilterKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.filterTracks?.[r.key], r.time);
      if (kf) set({ keyframeClipboard: { kind: 'filter', objectId: r.objectId, key: r.key, keyframe: kf } });
      return;
    }
    if (s.selectedRemapKeyframe) {
      const r = s.selectedRemapKeyframe;
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.symbolTimeTrack, r.time);
      if (kf) set({ keyframeClipboard: { kind: 'remap', objectId: r.objectId, keyframe: kf } });
      return;
    }
    if (s.selectedProgressKeyframe) {
      const r = s.selectedProgressKeyframe;
      // Motion progress keyframes can live inside a symbol (phase 8) -> resolve the active scene.
      const kf = find(selectActiveObjects(s).find((o) => o.id === r.objectId)?.motionPath?.progress, r.time);
      if (kf) set({ keyframeClipboard: { kind: 'progress', objectId: r.objectId, keyframe: kf } });
      return;
    }
  },
  pasteKeyframe() {
    const s = get();
    const clip = s.keyframeClipboard;
    if (!clip) return;
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    if (clip.kind === 'progress') {
      // Motion progress keyframes can live inside a symbol (phase 8) -> route to the active scene.
      const active = selectActiveObjects(s).find((o) => o.id === clip.objectId);
      if (!active?.motionPath) return;
      const next = upsertKeyframe(active.motionPath.progress, { ...clip.keyframe, time });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...active, motionPath: { ...active.motionPath, progress: next } }));
      get().selectProgressKeyframe({ objectId: active.id, time });
      return;
    }
    const obj = selectActiveObjects(s).find((o) => o.id === clip.objectId);
    if (!obj) return;
    const aid = selectActiveScope(s);
    switch (clip.kind) {
      case 'scalar': {
        const next = upsertKeyframe(obj.tracks[clip.property] ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, tracks: { ...obj.tracks, [clip.property]: next } }));
        get().selectKeyframe({ objectId: obj.id, property: clip.property, time });
        return;
      }
      case 'dash': {
        const next = upsertKeyframe(obj.dashOffsetTrack ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, dashOffsetTrack: next }));
        get().selectDashKeyframe({ objectId: obj.id, time });
        return;
      }
      case 'trim': {
        const trackKey = TRIM_TRACK_KEYS[clip.prop];
        const cur = obj.trim ?? { start: 0, end: 1, offset: 0 };
        const next = upsertKeyframe(cur[trackKey] ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, trim: { ...cur, [trackKey]: next } }));
        get().selectTrimKeyframe({ objectId: obj.id, prop: clip.prop, time });
        return;
      }
      case 'filter': {
        // Only onto an object that still has the filter the track belongs to.
        if (!obj.filters?.some((f) => clip.key.startsWith(`${f.id}.`))) return;
        const next = upsertKeyframe(obj.filterTracks?.[clip.key] ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, filterTracks: { ...obj.filterTracks, [clip.key]: next } }));
        get().selectFilterKeyframe({ objectId: obj.id, key: clip.key, time });
        return;
      }
      case 'remap': {
        const next = upsertKeyframe(obj.symbolTimeTrack ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, symbolTimeTrack: next }));
        get().selectRemapKeyframe({ objectId: obj.id, time });
        return;
      }
      case 'color': {
        const next = upsertColorKeyframe(obj.colorTracks?.[clip.property] ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, colorTracks: { ...obj.colorTracks, [clip.property]: next } }));
        get().selectColorKeyframe({ objectId: obj.id, property: clip.property, time });
        return;
      }
      case 'gradient': {
        const next = upsertGradientKeyframe(obj.gradientTracks?.[clip.property] ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, gradientTracks: { ...obj.gradientTracks, [clip.property]: next } }));
        get().selectGradientKeyframe({ objectId: obj.id, property: clip.property, time });
        return;
      }
      case 'shape': {
        const next = upsertShapeKeyframe(obj.shapeTrack ?? [], { ...clip.keyframe, time });
        get().commit(replaceObjectInScene(project, aid, { ...obj, shapeTrack: next }));
        get().selectShapeKeyframe({ objectId: obj.id, time });
        return;
      }
    }
  },
  deleteSelectedKeyframe() {
    const s = get();
    if (s.selectedCameraKeyframe) s.removeSelectedCameraKeyframe();
    else if (s.selectedProgressKeyframe) s.removeSelectedProgressKeyframe();
    else if (s.selectedGradientKeyframe) s.removeSelectedGradientKeyframe();
    else if (s.selectedColorKeyframe) s.removeSelectedColorKeyframe();
    else if (s.selectedDashKeyframe) s.removeSelectedDashKeyframe();
    else if (s.selectedTrimKeyframe) s.removeSelectedTrimKeyframe();
    else if (s.selectedRemapKeyframe) s.removeSelectedRemapKeyframe();
    else if (s.selectedFilterKeyframe) s.removeSelectedFilterKeyframe();
    else if (s.selectedShapeKeyframe) s.removeShapeKeyframe();
    else if (s.selectedKeyframe) s.removeSelectedKeyframe();
  },
  cutKeyframe() {
    if (get().selectedCameraKeyframe) return; // camera keys have no clipboard; never delete on cut
    get().copyKeyframe(); // snapshot into keyframeClipboard (S24); no commit
    get().deleteSelectedKeyframe(); // then remove it (one commit)
  },
  moveScalarKeyframe(ref, time, value) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === ref.objectId);
    const track = obj?.tracks[ref.property];
    const kf = track?.find((k) => Math.abs(k.time - ref.time) < KF_EPS);
    if (!obj || !track || !kf || !Number.isFinite(value) || isLockedInTree(obj, new Map(objects.map((o) => [o.id, o] as const)))) return;
    const t = Math.max(0, snapToFrame(time, project.meta.fps));
    const rest = track.filter((k) => k !== kf);
    if (rest.some((k) => Math.abs(k.time - t) < KF_EPS)) return; // never merge into another key
    if (Math.abs(t - kf.time) < KF_EPS && value === kf.value) return;
    const next = upsertKeyframe(rest, { ...kf, time: t, value });
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, [ref.property]: next } }));
    get().selectKeyframe({ objectId: obj.id, property: ref.property, time: t });
  },
  applyMotionPreset(presetId, opts) {
    const s = get();
    const preset = findMotionPreset(presetId, [...(s.history.present.motionPresets ?? []), ...s.presetLibrary]);
    if (!preset) return 0;
    const objects = selectActiveObjects(s);
    const ids = new Set(s.selectedObjectIds.length ? s.selectedObjectIds : s.selectedObjectId ? [s.selectedObjectId] : []);
    const fps = s.history.present.meta.fps;
    let n = 0;
    const next = objects.map((o) => {
      if (!ids.has(o.id) || lockedInScene(objects, o)) return o;
      n++;
      return { ...o, tracks: applyMotionPreset(o, preset, { start: s.time, duration: opts?.duration, fps }) };
    });
    if (n) get().commitActiveScene(next);
    return n;
  },
  saveMotionPreset(name) {
    const s = get();
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return null;
    const id = `custom-${newId()}`;
    const preset = presetFromObject(obj, { id, name: name.trim() || obj.name || 'My preset' });
    if (!preset) return null;
    set({ presetLibrary: [...s.presetLibrary, preset] });
    return id;
  },
  renameMotionPreset(id, name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const lib = get().presetLibrary;
    if (lib.some((p) => p.id === id)) {
      if (lib.some((p) => p.id === id && p.name !== trimmed)) set({ presetLibrary: lib.map((p) => (p.id === id ? { ...p, name: trimmed } : p)) });
      return;
    }
    const project = get().history.present;
    const list = project.motionPresets ?? [];
    if (!list.some((p) => p.id === id && p.name !== trimmed)) return;
    get().commit({ ...project, motionPresets: list.map((p) => (p.id === id ? { ...p, name: trimmed } : p)) });
  },
  deleteMotionPreset(id) {
    const lib = get().presetLibrary;
    if (lib.some((p) => p.id === id)) {
      set({ presetLibrary: lib.filter((p) => p.id !== id) });
      return;
    }
    const project = get().history.present;
    const list = project.motionPresets ?? [];
    if (!list.some((p) => p.id === id)) return;
    const next = list.filter((p) => p.id !== id);
    const out: Project = { ...project, motionPresets: next };
    if (!next.length) delete out.motionPresets;
    get().commit(out);
  },
  setPresetLibrary(presets) {
    set({ presetLibrary: [...presets] });
  },
  addPresetToLibrary(id) {
    const p = get().history.present.motionPresets?.find((x) => x.id === id);
    if (!p) return;
    set({ presetLibrary: mergePresets(get().presetLibrary, [p], newId).presets });
  },
  importPresetPack(json) {
    const { presets, added, skipped } = mergePresets(get().presetLibrary, readPresetPack(json), newId);
    if (added) set({ presetLibrary: presets });
    return { added, skipped };
  },
  presetPack(name) {
    return createPresetPack(get().presetLibrary, name);
  },
  insertScalarKeyframe(ref) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === ref.objectId);
    const track = obj?.tracks[ref.property];
    if (!obj || !track?.length || isLockedInTree(obj, new Map(objects.map((o) => [o.id, o] as const)))) return;
    const t = Math.max(0, snapToFrame(ref.time, project.meta.fps));
    const sel = { objectId: obj.id, property: ref.property, time: t };
    const existing = track.find((k) => Math.abs(k.time - t) < KF_EPS);
    if (existing) {
      get().selectKeyframe({ ...sel, time: existing.time });
      return;
    }
    const value = interpolate(track, t, ref.property === 'rotation');
    const i = track.findIndex((k, j) => k.time < t && j + 1 < track.length && track[j + 1].time > t);
    let next: ScalarKeyframe[];
    if (i >= 0) {
      const a = track[i];
      const halves = splitEasing(a.easing, (t - a.time) / (track[i + 1].time - a.time));
      const mid: ScalarKeyframe = { time: t, value, easing: halves ? halves[1] : a.easing, ...(a.rotationMode ? { rotationMode: a.rotationMode } : {}) };
      next = [...track.slice(0, i), { ...a, easing: halves ? halves[0] : a.easing }, mid, ...track.slice(i + 1)];
    } else {
      // Before the first key or after the last: the curve holds there, so the new key is flat.
      next = upsertKeyframe(track, { time: t, value, easing: 'linear' });
    }
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, [ref.property]: next } }));
    get().selectKeyframe(sel);
  },
  setScalarSegmentEasing(ref, easing) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === ref.objectId);
    const track = obj?.tracks[ref.property];
    if (!obj || !track || isLockedInTree(obj, new Map(objects.map((o) => [o.id, o] as const)))) return;
    let hit = false;
    const next = track.map((k) => {
      if (Math.abs(k.time - ref.time) >= KF_EPS) return k;
      hit = true;
      return { ...k, easing };
    });
    if (!hit) return;
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, [ref.property]: next } }));
  },
  retimeSelectedKeyframe(newTime) {
    const s = get();
    const project = s.history.present;
    const t = Math.max(0, snapToFrame(newTime, project.meta.fps));
    const find = <K extends { time: number }>(track: K[] | undefined, time: number) =>
      track?.find((k) => Math.abs(k.time - time) < KF_EPS);
    if (s.selectedCameraKeyframe) {
      const cam = selectActiveAssetId(s) == null ? selectActiveSceneCamera(s) : undefined;
      const moved = cam ? retimeCameraKey(cam, s.selectedCameraKeyframe, t) : null;
      if (!moved) return;
      get().commit(withActiveCamera(project, selectActiveSceneId(s), moved.camera));
      set({ selectedCameraKeyframe: moved.ref });
      return;
    }
    if (s.selectedKeyframe) {
      const r = s.selectedKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const track = obj && obj.tracks[r.property];
      const kf = find(track, r.time);
      if (!obj || !track || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertKeyframe(track.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, [r.property]: next } }));
      get().selectKeyframe({ objectId: obj.id, property: r.property, time: t });
      return;
    }
    if (s.selectedShapeKeyframe) {
      const r = s.selectedShapeKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const kf = find(obj?.shapeTrack, r.time);
      if (!obj || !obj.shapeTrack || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertShapeKeyframe(obj.shapeTrack.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack: next }));
      get().selectShapeKeyframe({ objectId: obj.id, time: t });
      return;
    }
    if (s.selectedColorKeyframe) {
      const r = s.selectedColorKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const track = obj?.colorTracks?.[r.property];
      const kf = find(track, r.time);
      if (!obj || !track || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertColorKeyframe(track.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, colorTracks: { ...obj.colorTracks, [r.property]: next } }));
      get().selectColorKeyframe({ objectId: obj.id, property: r.property, time: t });
      return;
    }
    if (s.selectedGradientKeyframe) {
      const r = s.selectedGradientKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const track = obj?.gradientTracks?.[r.property];
      const kf = find(track, r.time);
      if (!obj || !track || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertGradientKeyframe(track.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, gradientTracks: { ...obj.gradientTracks, [r.property]: next } }));
      get().selectGradientKeyframe({ objectId: obj.id, property: r.property, time: t });
      return;
    }
    if (s.selectedDashKeyframe) {
      const r = s.selectedDashKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const kf = find(obj?.dashOffsetTrack, r.time);
      if (!obj || !obj.dashOffsetTrack || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertKeyframe(obj.dashOffsetTrack.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, dashOffsetTrack: next }));
      get().selectDashKeyframe({ objectId: obj.id, time: t });
      return;
    }
    if (s.selectedTrimKeyframe) {
      const r = s.selectedTrimKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const trackKey = TRIM_TRACK_KEYS[r.prop];
      const track = obj?.trim?.[trackKey];
      const kf = find(track, r.time);
      if (!obj || !obj.trim || !track || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertKeyframe(track.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, trim: { ...obj.trim, [trackKey]: next } }));
      get().selectTrimKeyframe({ objectId: obj.id, prop: r.prop, time: t });
      return;
    }
    if (s.selectedFilterKeyframe) {
      const r = s.selectedFilterKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const track = obj?.filterTracks?.[r.key];
      const kf = find(track, r.time);
      if (!obj || !track || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertKeyframe(track.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, filterTracks: { ...obj.filterTracks, [r.key]: next } }));
      get().selectFilterKeyframe({ objectId: obj.id, key: r.key, time: t });
      return;
    }
    if (s.selectedRemapKeyframe) {
      const r = s.selectedRemapKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const kf = find(obj?.symbolTimeTrack, r.time);
      if (!obj || !obj.symbolTimeTrack || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertKeyframe(obj.symbolTimeTrack.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, symbolTimeTrack: next }));
      get().selectRemapKeyframe({ objectId: obj.id, time: t });
      return;
    }
    if (s.selectedProgressKeyframe) {
      const r = s.selectedProgressKeyframe;
      // Motion progress keyframes can live inside a symbol (phase 8) -> route to the active scene.
      const obj = selectActiveObjects(s).find((o) => o.id === r.objectId);
      const kf = find(obj?.motionPath?.progress, r.time);
      if (!obj || !obj.motionPath || !kf || Math.abs(t - r.time) < KF_EPS) return;
      const next = upsertKeyframe(obj.motionPath.progress.filter((k) => k !== kf), { ...kf, time: t });
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, motionPath: { ...obj.motionPath, progress: next } }));
      get().selectProgressKeyframe({ objectId: obj.id, time: t });
      return;
    }
  },
  deleteSelectedObject() {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s); // root, or the edited symbol's scene (47-edit)
    // Selected, non-locked ids that live in the ACTIVE scene (slice 36 bulk); lock cascades
    // from a parent group.
    const delLockById = new Map(objects.map((o) => [o.id, o]));
    const ids = s.selectedObjectIds.filter((id) => {
      const o = objects.find((x) => x.id === id);
      return !!o && !isLockedInTree(o, delLockById);
    });
    if (ids.length === 0) return;
    // Cascade: deleting a group CONTAINER removes its whole subtree (recursively for NESTED groups,
    // 45e) so descendants aren't orphaned with a dangling parentId.
    const toDelete = new Set(ids);
    for (let changed = true; changed; ) {
      changed = false;
      for (const o of objects) {
        if (o.parentId && toDelete.has(o.parentId) && !toDelete.has(o.id)) {
          toDelete.add(o.id);
          changed = true;
        }
      }
    }
    const candidateAssetIds = new Set<string>();
    for (const o of objects) if (toDelete.has(o.id) && o.assetId) candidateAssetIds.add(o.assetId);
    // Layer parenting (roadmap 20): followers of a deleted object stop following, in place.
    const kept = releaseFollows(objects, toDelete, snapToFrame(s.time, project.meta.fps), project.assets);
    // Mask layers: deleting a mask unlinks the objects it masked (they render unmasked anyway;
    // this keeps the file free of dangling links validate would warn about).
    const nextObjects = kept
      .filter((o) => !toDelete.has(o.id))
      .map((o) => {
        if (o.maskedBy === undefined || !toDelete.has(o.maskedBy)) return o;
        const rest = { ...o };
        delete rest.maskedBy;
        return rest;
      });
    if (nextObjects.length === objects.length) return; // nothing removed -> no commit
    // Write the active scene back (root project.objects, the edited symbol asset, or a scene).
    let nextProject = withSceneObjects(project, selectActiveScope(s), nextObjects);
    // Cross-scene, symbol-preserving prune: drop a deleted object's vector/svg asset only when it
    // is referenced nowhere in the post-delete project; never prune symbol (library) / audio assets.
    const referenced = collectReferencedAssetIds(nextProject);
    const prunedAssets = nextProject.assets.filter((a) => {
      if (!candidateAssetIds.has(a.id)) return true;
      if (a.kind === 'symbol' || a.kind === 'audio') return true;
      return referenced.has(a.id);
    });
    nextProject = { ...nextProject, assets: prunedAssets };
    get().commit(nextProject);
    get().selectObject(null);
  },
  reorderSelected(op) {
    const s = get();
    const id = s.selectedObjectId;
    if (id == null) return;
    const cur = selectActiveObjects(s);
    const objects = reorderObjects(cur, id, op);
    if (objects === cur) return; // no-op -> no commit
    get().commitActiveScene(objects);
  },
  moveObjectToTarget(draggedId, targetId) {
    const s = get();
    const cur = selectActiveObjects(s);
    const objects = moveObjectToTargetPure(cur, draggedId, targetId);
    if (objects === cur) return; // no-op -> no commit
    get().commitActiveScene(objects);
  },
  toggleObjectVisibility(id) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === id);
    if (!obj) return;
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, hidden: !obj.hidden }));
  },
  toggleObjectLock(id) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === id);
    if (!obj) return; // unknown id -> no-op
    const locking = !obj.locked;
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, locked: locking }));
    // Drop a freshly-locked object from the selection (it can't be edited/deleted).
    if (locking && get().selectedObjectIds.includes(id)) {
      const next = get().selectedObjectIds.filter((x) => x !== id);
      set({ selectedObjectIds: next, selectedObjectId: next.at(-1) ?? null });
    }
  },
  paintBucketAt(x, y) {
    const s = get();
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const scope = selectActiveScope(s);
    const view = { ...project, objects: selectActiveObjects(s) };
    const r = applyPaintBucket(view, { x, y }, time, s.bucketColor, { ...(s.autoKey ? { keyAt: time } : {}) });
    if (r.refused === 'locked') {
      s.pushToast('error', 'That shape is locked.');
      return;
    }
    if (r.target.kind === 'stroke') {
      s.pushToast('info', 'The bucket fills areas: click inside a shape or an area closed by lines, not on a line.');
      return;
    }
    if (r.target.kind === 'open') {
      s.pushToast('info', 'Nothing closed to fill here: the lines around this spot leave a gap.');
      return;
    }
    get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
  },
  eraseAlong(points) {
    const s = get();
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const scope = selectActiveScope(s);
    const view = { ...project, objects: selectActiveObjects(s) };
    const r = applyEraser(view, points, s.eraserSize, time);
    if (r.erased.length === 0 && r.deleted.length === 0) {
      if (r.skipped.length > 0) {
        const why = r.skipped[0].reason;
        s.pushToast('info', why === 'locked' ? 'That shape is locked.' : why === 'morphing' ? "Shapes with shape keys can't be erased." : "Shapes with an animated size can't be erased.");
      }
      return;
    }
    let next = { ...withSceneObjects(project, scope, r.objects), assets: r.assets };
    if (r.deleted.length) {
      // Drop the assets of shapes erased away, unless something else still uses them.
      const gone = new Set(view.objects.filter((o) => r.deleted.includes(o.id)).map((o) => o.assetId));
      const referenced = collectReferencedAssetIds(next);
      next = { ...next, assets: next.assets.filter((a) => !gone.has(a.id) || a.kind === 'symbol' || referenced.has(a.id)) };
      const keep = s.selectedObjectIds.filter((id) => !r.deleted.includes(id));
      if (keep.length !== s.selectedObjectIds.length) set({ selectedObjectIds: keep, selectedObjectId: keep.at(-1) ?? null });
    }
    get().commit(next);
  },
  lassoSelect(points, additive) {
    const s = get();
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const scope = selectActiveScope(s);
    const view = { ...project, objects: selectActiveObjects(s) };
    const loop = lassoArea(points);
    if (loop.length === 0) return;
    // One drawing selected and the loop partly over it: cut the looped part out.
    if (s.selectedObjectIds.length === 1 && s.selectedObjectId && !additive) {
      const r = applyLassoCut(view, s.selectedObjectId, points, time);
      if (!('refused' in r)) {
        get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
        get().selectObject(r.insideId);
        return;
      }
      const why: Partial<Record<typeof r.refused, string>> = {
        locked: 'That shape is locked.',
        'live-boolean': "Live boolean results can't be cut with the lasso.",
        morphing: "Shapes with shape keys can't be cut with the lasso.",
        'animated-shape': "Shapes with an animated size can't be cut with the lasso.",
      };
      const msg = why[r.refused];
      if (msg) {
        s.pushToast('info', msg);
        return;
      }
    }
    // Otherwise select what the loop touches (the marquee's rules, with a loop for a rectangle).
    const byId = new Map(view.objects.map((o) => [o.id, o] as const));
    const hits = view.objects
      .filter((o) => !isRenderHidden(o, byId) && !isLockedInTree(o, byId) && isExposedAt(o, byId, time) !== false)
      .filter((o) => {
        const a = objectAABB(o, view.assets.find((as) => as.id === o.assetId), time);
        return a ? lassoTouchesBox(loop, a) : false;
      })
      .map((o) => o.id);
    get().selectObjectsExpandingGroups(additive ? [...s.selectedObjectIds, ...hits] : hits);
  },
  setWarpMode(mode) {
    set({ warpMode: mode });
  },
  warpSelected(warp) {
    const s = get();
    const id = s.selectedObjectId;
    if (!id || s.selectedObjectIds.length !== 1) return;
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const scope = selectActiveScope(s);
    const r = applyWarp(selectActiveObjects(s), project.assets, id, warp, time);
    if ('refused' in r) {
      const why: Record<typeof r.refused, string> = {
        'not-a-drawing': 'Distort and envelope work on one shape or path.',
        locked: 'That shape is locked.',
        morphing: "Shapes with shape keys can't be distorted. Distort a frame-by-frame drawing instead.",
        'animated-shape': "Shapes with an animated size can't be distorted.",
        'live-boolean': "Live boolean results can't be distorted.",
        skinned: "Drawings bound to bones can't be distorted.",
        empty: 'That shape has no outline to distort.',
      };
      s.pushToast('info', why[r.refused]);
      return;
    }
    get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
  },
  bakePerspective(distance) {
    const s = get();
    const id = s.selectedObjectId;
    if (!id || s.selectedObjectIds.length !== 1) {
      s.pushToast('info', 'Select one shape or path to bake its perspective.');
      return;
    }
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const scope = selectActiveScope(s);
    const r = applyPerspective(selectActiveObjects(s), project.assets, id, time, distance);
    if ('refused' in r) {
      const why: Record<typeof r.refused, string> = {
        'not-a-drawing': 'Bake perspective works on one shape or path.',
        locked: 'That shape is locked.',
        morphing: "Shapes with shape keys can't be baked.",
        'animated-shape': "Shapes with an animated size can't be baked.",
        'live-boolean': "Live boolean results can't be baked.",
        skinned: "Drawings bound to bones can't be baked.",
        empty: 'That shape has no outline to bake.',
        flat: 'Turn the shape with 3D Rotation first, then bake its perspective.',
        'animated-3d': 'Perspective bakes a still pose. Remove the 3D rotation keys or modifiers first.',
        'too-close': 'Part of the shape would pass the eye. Use a smaller angle.',
        'zero-scale': "A shape scaled to zero can't be baked.",
      };
      s.pushToast('info', why[r.refused]);
      return;
    }
    get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
  },
  requestTraceBitmap() {
    set({ traceBitmapRequest: get().traceBitmapRequest + 1 });
  },
  traceBitmap(objectId, regions) {
    const s = get();
    const project = s.history.present;
    const scope = selectActiveScope(s);
    const r = applyTrace(selectActiveObjects(s), project.assets, objectId, regions);
    if ('refused' in r) {
      const why: Record<typeof r.refused, string> = {
        'not-an-image': 'Trace Bitmap works on one imported picture.',
        locked: 'That picture is locked.',
        empty: 'Nothing to trace: the picture is empty or fully transparent.',
      };
      s.pushToast('info', why[r.refused]);
      return;
    }
    get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
    get().selectObject(objectId);
  },
  setWidthProfile(profile) {
    const s = get();
    const id = s.selectedObjectId;
    if (!id || s.selectedObjectIds.length !== 1) {
      s.pushToast('info', 'Select one shape or path to change its stroke width profile.');
      return;
    }
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const scope = selectActiveScope(s);
    const r = applyWidthProfile(selectActiveObjects(s), project.assets, id, profile, time);
    if ('refused' in r) {
      const why: Record<typeof r.refused, string> = {
        'not-a-drawing': 'Stroke width profiles work on one shape or path.',
        locked: 'That shape is locked.',
        'live-boolean': "Live boolean results can't take a width profile.",
        'no-stroke': 'Give the shape a stroke first.',
        'animated-shape': "Shapes with an animated size can't take a width profile.",
      };
      s.pushToast('info', why[r.refused]);
      return;
    }
    if (r.assets === project.assets && r.objects === selectActiveObjects(s)) return; // nothing to clear
    get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
  },
  setStrokeBrush(brush) {
    const s = get();
    const id = s.selectedObjectId;
    if (!id || s.selectedObjectIds.length !== 1) {
      s.pushToast('info', 'Select one shape or path to give its stroke a brush.');
      return;
    }
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const scope = selectActiveScope(s);
    const r = applyStrokeBrush(selectActiveObjects(s), project.assets, id, brush, time);
    if ('refused' in r) {
      const why: Record<typeof r.refused, string> = {
        'not-a-drawing': 'Art and pattern brushes work on one shape or path.',
        locked: 'That shape is locked.',
        'live-boolean': "Live boolean results can't take a brush.",
        'no-stroke': 'Give the shape a stroke first.',
        'animated-shape': "Shapes with an animated size can't take a brush.",
        'bad-brush': 'Choose a symbol and Art or Pattern.',
        'no-drawing': 'That symbol has nothing to draw with.',
        self: "A drawing can't be its own brush.",
      };
      s.pushToast('info', why[r.refused]);
      return;
    }
    if (r.assets === project.assets && r.objects === selectActiveObjects(s)) return;
    get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
  },
  setPropertyModifier(property, patch) {
    const s = get();
    const objects = selectActiveObjects(s);
    const byId = new Map(objects.map((o) => [o.id, o] as const));
    const obj = s.selectedObjectId ? byId.get(s.selectedObjectId) : undefined;
    if (!obj || isLockedInTree(obj, byId)) {
      s.pushToast('error', 'Select an unlocked object to add a modifier.');
      return;
    }
    if (!isModifierTarget(property)) return;
    if (patch?.wiggle && !canWiggle(property)) return; // colors / gradients / shape morph loop only
    const next = withModifier(obj, property, patch);
    if (JSON.stringify(next.modifiers ?? null) === JSON.stringify(obj.modifiers ?? null)) return; // no change -> no commit
    let project = replaceObjectInScene(s.history.present, selectActiveScope(s), next);
    const addsWiggle = !!next.modifiers?.[property]?.wiggle && !obj.modifiers?.[property]?.wiggle;
    if (addsWiggle && !project.scenes && project.meta.durationMode !== 'manual' && computeProjectDuration(project) === 0) {
      project = { ...project, meta: { ...project.meta, durationMode: 'manual', duration: 2 } };
      s.pushToast('info', 'Nothing else is animated yet, so the timeline is now 2 s long for the wiggle to play.');
    }
    get().commit(project);
  },
  setBlendMode(mode, ids) {
    const s = get();
    const objects = selectActiveObjects(s);
    const byId = new Map(objects.map((o) => [o.id, o] as const));
    const targets = (ids ?? s.selectedObjectIds)
      .map((id) => byId.get(id))
      .filter((o): o is SceneObject => !!o && !isLockedInTree(o, byId));
    if (targets.length === 0) {
      s.pushToast('error', 'Select an unlocked object to set its blend mode.');
      return;
    }
    const want = mode && isBlendMode(mode) ? mode : undefined;
    if (targets.every((o) => o.blendMode === want)) return; // no change -> no commit
    const targetIds = new Set(targets.map((o) => o.id));
    get().commitActiveScene(
      objects.map((o) => {
        if (!targetIds.has(o.id)) return o;
        if (want) return { ...o, blendMode: want };
        const rest = { ...o };
        delete rest.blendMode;
        return rest;
      }),
    );
  },
  toggleGuide(ids) {
    const s = get();
    const objects = selectActiveObjects(s);
    const byId = new Map(objects.map((o) => [o.id, o] as const));
    const targets = (ids ?? s.selectedObjectIds)
      .map((id) => byId.get(id))
      .filter((o): o is SceneObject => !!o && !isLockedInTree(o, byId));
    if (targets.length === 0) {
      s.pushToast('error', 'Select an unlocked object to make it a guide.');
      return;
    }
    const making = targets.some((o) => !o.guide);
    const targetIds = new Set(targets.map((o) => o.id));
    get().commitActiveScene(
      objects.map((o) => {
        if (!targetIds.has(o.id)) return o;
        if (making) return { ...o, guide: true };
        const rest = { ...o };
        delete rest.guide;
        return rest;
      }),
    );
  },
  renameObject(id, name) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === id);
    if (!obj || obj.name === name) return; // unknown / unchanged -> no-op
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, name }));
  },
  addVectorShape(shapeType, bounds) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const activeId = selectActiveScope(s);
    const asset = createVectorAsset(shapeType);
    const shapeBase =
      shapeType === 'ellipse'
        ? { radiusX: bounds.width / 2, radiusY: bounds.height / 2 }
        : { width: bounds.width, height: bounds.height };
    const obj = createSceneObject(asset.id, {
      name: `${asset.name} ${nextZOrder(objects) + 1}`,
      zOrder: nextZOrder(objects),
      anchorMode: 'fraction',
      anchorX: 0.5,
      anchorY: 0.5,
      base: { ...DEFAULT_TRANSFORM, x: bounds.x, y: bounds.y },
      shapeBase,
    });
    // Frame-by-frame: with a frame layer targeted, the new object lands in the key under the
    // playhead (same id, so the selection below still names it). No-op otherwise.
    const placed = placeInTargetFrameKey(get(), project, activeId, asset, obj);
    get().commit(appendObjectToScene(placed.project, activeId, asset, placed.obj));
    set({ selectedObjectId: obj.id, selectedObjectIds: [obj.id], selectedKeyframe: null, activeTool: 'select' });
  },
  addTextObject(x, y) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const activeId = selectActiveScope(s);
    const asset = createTextAsset({});
    const obj = createSceneObject(asset.id, {
      name: `Text ${nextZOrder(objects) + 1}`,
      zOrder: nextZOrder(objects),
      anchorMode: 'absolute',
      anchorX: 0,
      anchorY: 0,
      base: { ...DEFAULT_TRANSFORM, x, y },
    });
    // Frame-by-frame: with a frame layer targeted, the new object lands in the key under the
    // playhead (same id, so the selection below still names it). No-op otherwise.
    const placed = placeInTargetFrameKey(get(), project, activeId, asset, obj);
    get().commit(appendObjectToScene(placed.project, activeId, asset, placed.obj));
    set({ selectedObjectId: obj.id, selectedObjectIds: [obj.id], selectedKeyframe: null, activeTool: 'select' });
  },
  addVectorPath(path, styleSeed) {
    // Semantically addVectorPath(path) === addVectorOutline([path]) — delegate so the two can't
    // drift; see addVectorOutline for the (single-ring-equivalent) normalization it performs.
    get().addVectorOutline([path], styleSeed);
  },
  addBrushStrokes(strokes, groupName = 'Symmetry') {
    const valid = strokes.filter((st) => st.rings.length > 0 && st.rings[0].nodes.length >= 2);
    if (valid.length === 0) return;
    if (valid.length === 1) {
      get().addVectorOutline(valid[0].rings, valid[0].style);
      return;
    }
    const s = get();
    const activeId = selectActiveScope(s);
    const inFrameLayer = !!selectTargetFrameLayer(s);
    let project = s.history.present;
    const ids: string[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const st of valid) {
      // Same normalisation as addVectorOutline: the rings' combined box moves to the local origin.
      const box = pathBoundsRings(st.rings[0], st.rings.slice(1));
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.width);
      maxY = Math.max(maxY, box.y + box.height);
      const shift = (p: PathData): PathData => ({
        closed: p.closed,
        nodes: p.nodes.map((n) => ({ anchor: { x: n.anchor.x - box.x, y: n.anchor.y - box.y }, ...(n.in ? { in: n.in } : {}), ...(n.out ? { out: n.out } : {}) })),
      });
      const normalized = st.rings.map(shift);
      const asset = createVectorAsset('path', {
        path: normalized[0],
        ...(normalized.length > 1 ? { compoundRings: normalized.slice(1) } : {}),
        style: { ...PATH_DEFAULT_STYLE, ...st.style },
      });
      const scene = sceneObjectsOf(project, activeId);
      const obj = createSceneObject(asset.id, {
        name: `${asset.name} ${nextZOrder(scene) + 1}`,
        zOrder: nextZOrder(scene),
        anchorMode: 'fraction',
        anchorX: 0.5,
        anchorY: 0.5,
        base: { ...DEFAULT_TRANSFORM, x: box.x, y: box.y },
      });
      const placed = placeInTargetFrameKey(s, project, activeId, asset, obj);
      project = appendObjectToScene(placed.project, activeId, asset, placed.obj);
      ids.push(obj.id);
    }
    if (inFrameLayer) {
      // Drawings in a frame-by-frame key stay loose (a key holds drawings, not groups).
      get().commit(project);
      set({ selectedObjectId: ids[0], selectedObjectIds: ids, selectedKeyframe: null, selectedNodeIndex: null });
      return;
    }
    const scene = sceneObjectsOf(project, activeId);
    const group = { ...createGroupObject({ id: newId(), anchorX: (minX + maxX) / 2, anchorY: (minY + maxY) / 2, zOrder: nextZOrder(scene) }), name: groupName };
    const members = new Set(ids);
    get().commit(withSceneObjects(project, activeId, [...scene.map((o) => (members.has(o.id) ? { ...o, parentId: group.id } : o)), group]));
    set({ selectedObjectId: group.id, selectedObjectIds: [group.id], selectedKeyframe: null, selectedNodeIndex: null });
  },
  decoFill(req) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const scope = selectActiveScope(s);
    const time = snapToFrame(s.time, project.meta.fps);
    let area = { x: 0, y: 0, width: project.meta.width, height: project.meta.height };
    let keep: ((x: number, y: number) => boolean) | undefined;
    if (req.inSelection) {
      const sel = s.selectedObjectIds.length === 1 ? objects.find((o) => o.id === s.selectedObjectIds[0]) : undefined;
      const box = sel ? entityAABB(sel, objects, project.assets, time) : null;
      if (!sel || !box) {
        get().pushToast('error', 'Select one object to fill.');
        return 0;
      }
      area = { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY };
      // A drawing fills its own outline, not just its box.
      const asset = project.assets.find((a) => a.id === sel.assetId);
      if (asset?.kind === 'vector') {
        const rings = objectToWorldPolygon({ ...project, objects }, sel, time);
        if (rings.length && rings[0].length > 3) keep = (x, y) => insidePairRings(rings, x, y);
      }
    }
    let result;
    try {
      result = buildDecoFill(project, { ...req, area, ...(keep ? { keep } : {}), ids: newId, zOrder: nextZOrder(objects) });
    } catch (e) {
      get().pushToast('error', e instanceof Error ? e.message : String(e));
      return 0;
    }
    if (result.count === 0) {
      get().pushToast('error', 'Nothing fits there: try a smaller spacing or a bigger area.');
      return 0;
    }
    get().commit(withSceneObjects({ ...project, assets: [...project.assets, ...result.assets] }, scope, [...objects, ...result.objects]));
    set({ selectedObjectId: result.groupId, selectedObjectIds: [result.groupId], selectedKeyframe: null, selectedNodeIndex: null });
    return result.count;
  },
  addVectorOutline(rings, styleSeed) {
    if (rings.length === 0 || rings[0].nodes.length < 2) return;
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const activeId = selectActiveScope(s);
    // Combined bbox across EVERY ring (union), not just rings[0] — a compound ring (e.g. a hole)
    // can extend beyond the primary ring's own bounds, and every ring must shift by the SAME
    // origin to stay correctly positioned relative to one another.
    const box = pathBoundsRings(rings[0], rings.slice(1));
    // Normalize so the combined bbox top-left sits at local origin; the object transform places
    // it. Handles (in/out) are anchor-relative offsets — translation-invariant, left untouched.
    const shift = (p: PathData): PathData => ({
      closed: p.closed,
      nodes: p.nodes.map((n) => ({
        anchor: { x: n.anchor.x - box.x, y: n.anchor.y - box.y },
        ...(n.in ? { in: n.in } : {}),
        ...(n.out ? { out: n.out } : {}),
      })),
    });
    const normalized = rings.map(shift);
    const compoundRings = normalized.slice(1);
    const asset = createVectorAsset('path', {
      path: normalized[0],
      ...(compoundRings.length > 0 ? { compoundRings } : {}),
      style: { ...PATH_DEFAULT_STYLE, ...styleSeed },
    });
    const obj = createSceneObject(asset.id, {
      name: `${asset.name} ${nextZOrder(objects) + 1}`,
      zOrder: nextZOrder(objects),
      anchorMode: 'fraction',
      anchorX: 0.5,
      anchorY: 0.5,
      base: { ...DEFAULT_TRANSFORM, x: box.x, y: box.y },
    });
    // Frame-by-frame: with a frame layer targeted, the new object lands in the key under the
    // playhead (same id, so the selection below still names it). No-op otherwise.
    const placed = placeInTargetFrameKey(get(), project, activeId, asset, obj);
    get().commit(appendObjectToScene(placed.project, activeId, asset, placed.obj));
    set({ selectedObjectId: obj.id, selectedObjectIds: [obj.id], selectedKeyframe: null, selectedNodeIndex: null, activeTool: 'node' });
  },
  addPencilStroke(points) {
    const s = get();
    const { path } = pencilStroke(points, { mode: s.pencilMode });
    if (path.nodes.length < 2) return;
    get().addVectorOutline([path], {
      fill: 'none',
      stroke: s.pencilColor,
      strokeWidth: s.pencilWidth,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    });
    // addVectorOutline hands over to the Node tool (brush behaviour); a pencil keeps drawing.
    if (get().history.present !== s.history.present) set({ activeTool: 'pencil' });
  },
  breakApartSelected(outlines) {
    const s = get();
    const ids = s.selectedObjectIds.length ? s.selectedObjectIds : s.selectedObjectId ? [s.selectedObjectId] : [];
    if (ids.length === 0) {
      s.pushToast('info', 'Select a group, symbol instance or text to break apart.');
      return;
    }
    const project = s.history.present;
    const scope = selectActiveScope(s);
    const r = breakApartObjects(selectActiveObjects(s), project.assets, ids, {
      time: snapToFrame(s.time, project.meta.fps),
      outline: (t) => outlines?.[textOutlineKey(t)] ?? null,
    });
    const skips = r.skipped.map((x) => `${objectLabel(s, x.id)}: ${x.reason}.`);
    if (r.selected.length === 0) {
      s.pushToast('info', `Nothing to break apart. ${skips.join(' ')}`.trim());
      return;
    }
    get().commit({ ...withSceneObjects(project, scope, r.objects), assets: r.assets });
    get().selectObjects(r.selected);
    const extra = [...r.notes, ...skips.map((x) => `Skipped ${x}`)];
    if (extra.length) get().pushToast('info', extra.join(' '));
  },
  distributeSelectedToLayers() {
    const s = get();
    const ids = s.selectedObjectIds.length ? s.selectedObjectIds : s.selectedObjectId ? [s.selectedObjectId] : [];
    if (ids.length === 0) {
      s.pushToast('info', 'Select the objects (or a group) to distribute to layers.');
      return;
    }
    const project = s.history.present;
    const scope = selectActiveScope(s);
    const r = distributeObjects(selectActiveObjects(s), project.assets, ids, { time: snapToFrame(s.time, project.meta.fps) });
    const skips = r.skipped.map((x) => `${objectLabel(s, x.id)}: ${x.reason}.`);
    if (r.selected.length === 0) {
      s.pushToast('info', `Nothing to distribute. ${skips.join(' ')}`.trim());
      return;
    }
    get().commit(withSceneObjects(project, scope, r.objects));
    get().selectObjects(r.selected);
    const extra = [...r.notes, ...skips.map((x) => `Skipped ${x}`)];
    if (extra.length) get().pushToast('info', extra.join(' '));
  },
  addPrimitive(spec) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const activeId = selectActiveScope(s);
    const path = primitivePathFromSpec(spec); // stage frame
    if (path.nodes.length < 2) return;
    const box = pathBounds(path);
    // Normalize like addVectorPath; store the spec in the SAME local frame so a later
    // re-edit regenerates around the same centre (base + (cx,cy) stays put).
    const normalized: PathData = {
      closed: path.closed,
      nodes: path.nodes.map((n) => ({
        anchor: { x: n.anchor.x - box.x, y: n.anchor.y - box.y },
        ...(n.in ? { in: n.in } : {}),
        ...(n.out ? { out: n.out } : {}),
      })),
    };
    const local: PrimitiveSpec = { ...spec, cx: spec.cx - box.x, cy: spec.cy - box.y };
    const asset = createVectorAsset('path', { path: normalized, style: { ...PATH_DEFAULT_STYLE }, primitive: local });
    const obj = createSceneObject(asset.id, {
      name: `${asset.name} ${nextZOrder(objects) + 1}`,
      zOrder: nextZOrder(objects),
      anchorMode: 'fraction',
      anchorX: 0.5,
      anchorY: 0.5,
      base: { ...DEFAULT_TRANSFORM, x: box.x, y: box.y },
    });
    // Frame-by-frame: with a frame layer targeted, the new object lands in the key under the
    // playhead (same id, so the selection below still names it). No-op otherwise.
    const placed = placeInTargetFrameKey(get(), project, activeId, asset, obj);
    get().commit(appendObjectToScene(placed.project, activeId, asset, placed.obj));
    set({ selectedObjectId: obj.id, selectedObjectIds: [obj.id], selectedKeyframe: null, selectedNodeIndex: null, activeTool: 'node' });
  },
  setPrimitiveParam(param, value) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    const asset = obj ? project.assets.find((a) => a.id === obj.assetId) : undefined;
    if (!obj || !asset || asset.kind !== 'vector' || !asset.primitive) return;
    // A morphing object's primitive params are shadowed by shapeTrack (sample.ts's morph-wins
    // branch) — writing them here would just recreate the orphan track that the shapeTrack-add
    // strip (addShapeKeyframe / setPathData) removes. Silent no-op, same gate style as above.
    if (obj.shapeTrack && obj.shapeTrack.length > 0) return;
    if (!Number.isFinite(value)) return; // reject NaN/Infinity for every param, not just rotation
    // Guard kind-specific params so a mismatched call can't write a stale field
    // (e.g. 'sides' onto a star). cornerRadius applies to both kinds.
    if (param === 'sides' && asset.primitive.kind !== 'polygon') return;
    if ((param === 'points' || param === 'innerRatio') && asset.primitive.kind !== 'star') return;
    // sides/points round (not floor), matching sample.ts's per-frame primitive-track clamp.
    const clamped =
      param === 'sides'
        ? Math.max(3, Math.round(value))
        : param === 'points'
          ? Math.max(2, Math.round(value))
          : param === 'innerRatio'
            ? Math.min(0.99, Math.max(0.01, value))
            : param === 'rotation'
              ? value // track stores degrees raw; finite already guaranteed above
              : Math.max(0, value); // cornerRadius
    // autoKey ON: keyframe the mapped track at the snapped playhead; the spec is left untouched
    // (sampling regenerates the path from obj.tracks per frame — Task 2).
    const TRACK_OF = {
      sides: 'sides', points: 'starPoints', innerRatio: 'innerRatio',
      cornerRadius: 'cornerRadius', rotation: 'primitiveRotation',
    } as const;
    if (s.autoKey) {
      const prop = TRACK_OF[param];
      const time = snapToFrame(s.time, project.meta.fps);
      const existing = obj.tracks[prop] ?? [];
      const priorEasing = existing.find((k) => Math.abs(k.time - time) < KF_EPS)?.easing ?? 'linear';
      const next = upsertKeyframe(existing, createKeyframe(time, clamped, { easing: priorEasing }));
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, [prop]: next } }));
      return;
    }
    // autoKey OFF: today's spec-overwrite; rotation input arrives in degrees, spec stores radians.
    const specValue = param === 'rotation' ? (clamped * Math.PI) / 180 : clamped;
    const next: PrimitiveSpec = { ...asset.primitive, [param]: specValue };
    const nextAsset: VectorAsset = { ...asset, primitive: next, path: primitivePathFromSpec(next) };
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === asset.id ? nextAsset : a)) });
  },
  setPathData(path, structural) {
    const s = get();
    const project = s.history.present;
    const ctx = selectedPathCtx(get);
    if (!ctx) return;
    const { obj, asset } = ctx;
    // Route to a shape keyframe at the playhead once a morph track exists; otherwise
    // edit the static base (Slice 2 behavior). "Add shape keyframe" is the opt-in.
    if (obj.shapeTrack && obj.shapeTrack.length > 0) {
      const time = snapToFrame(s.time, project.meta.fps);
      const existing = obj.shapeTrack.find((k) => Math.abs(k.time - time) < KF_EPS);
      // Preserve the existing keyframe's fields; only replace the path (and realign
      // nodeEasings on a structural count change). New keyframes default to linear.
      const nodeEasings = structural
        ? spliceNodeEasings(existing?.nodeEasings, structural.index, structural.op)
        : existing?.nodeEasings;
      const correspondence = structural
        ? spliceCorrespondence(existing?.correspondence, structural.index, structural.op)
        : existing?.correspondence;
      const merged: ShapeKeyframe = existing
        ? { ...existing, path, nodeEasings, correspondence }
        : { time, path, easing: 'linear' };
      const shapeTrack = upsertShapeKeyframe(obj.shapeTrack, merged);
      // A shapeTrack (once non-empty) wins over primitive params in sampleObject's morph-wins
      // branch (sample.ts:64) — any lingering primitive-param tracks (e.g. from before the
      // FIRST shape keyframe was added, see addShapeKeyframe) are shadowed dead weight that
      // still inflates computeProjectDuration. Self-heal on every shapeTrack-present commit,
      // not just the first (omitPrimitiveTracks precedent, store-internals.ts:753).
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack, tracks: omitPrimitiveTracks(obj.tracks) }));
    } else {
      // A node edit detaches any parametric primitive spec — it becomes a free path. Strip
      // the primitive param tracks in the SAME commit (orphaned tracks would silently inflate
      // computeProjectDuration once nothing regenerates the path from them).
      const next = { ...asset, path, primitive: undefined };
      const withAsset = { ...project, assets: project.assets.map((a) => (a.id === asset.id ? next : a)) };
      get().commit(replaceObjectInScene(withAsset, selectActiveScope(s), { ...obj, tracks: omitPrimitiveTracks(obj.tracks) }));
    }
  },
  setRingPathData(ring, path, structural) {
    // Ring 0 = primary path: reuse setPathData (morph-aware, primitive-detach). Rings >=1
    // are static boolean compoundRings: write the addressed ring directly (no shapeTrack).
    if (ring === 0) {
      get().setPathData(path, structural);
      return;
    }
    const s = get();
    const ctx = selectedPathCtx(get);
    if (!ctx) return;
    const { asset } = ctx;
    const rings = (asset.compoundRings ?? []).slice();
    const k = ring - 1;
    if (k >= rings.length) return; // ring >= 1 guaranteed above, so k >= 0
    rings[k] = path;
    const next = { ...asset, compoundRings: rings };
    const project = s.history.present;
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === asset.id ? next : a)) });
  },
  cutSelectedPathAt(segmentIndex, t) {
    const s = get();
    const project = s.history.present;
    const activeObjects = selectActiveObjects(s);
    const obj = activeObjects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return; // nothing selected: nothing to gate against — silent, like the other node ops
    // Lock cascades from a parent group (M4 lock-cascade helper) — a mutating op, so (unlike the
    // read-only eyedropper) it must gate on lock, checked against the ACTIVE scope's objects.
    const cutLockById = new Map(activeObjects.map((o) => [o.id, o]));
    if (isLockedInTree(obj, cutLockById)) {
      get().pushToast('error', "Can't cut a locked path.");
      return;
    }
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector' || asset.shapeType !== 'path') {
      get().pushToast('error', "Can't cut — select a path.");
      return;
    }
    // NEW rule (deliberately diverging from node-editing's edit-current-keyframe precedent): a
    // structural split into two objects can't be expressed across a shape-morph's keyframes.
    if (obj.shapeTrack && obj.shapeTrack.length > 0) {
      get().pushToast('error', "Can't cut a morphing path");
      return;
    }
    // What happens to the holes has no v1 answer (design spec) — block until released.
    if (asset.compoundRings && asset.compoundRings.length > 0) {
      get().pushToast('error', 'Release compound shapes before cutting');
      return;
    }
    // A live-boolean RESULT's path is derived every frame from its operands — not editable here.
    if (obj.boolean) {
      get().pushToast('error', "Can't cut a boolean result.");
      return;
    }
    // What happens to the group when one of its members is split into two has no v1 answer —
    // block until ungrouped. Stage.tsx routes a scissors press through the same group-atomic
    // selection the select tool uses (so pressing a grouped path's element selects the GROUP,
    // never the child directly), but a directly-set/stale child selection can still reach here —
    // this gate closes that path too.
    if (obj.parentId) {
      get().pushToast('error', "Can't cut a grouped path — ungroup first.");
      return;
    }
    // An operand consumed by a live boolean isn't reachable on stage via the group-atomic click
    // path, but (like the parentId gate above) a directly-set selection can still name it.
    if (activeObjects.some((o) => o.boolean?.operandIds.includes(obj.id))) {
      get().pushToast('error', 'Release the boolean before cutting.');
      return;
    }

    // asset.path is optional in the type (only meaningful when shapeType === 'path'), but the
    // gate above already confirmed that — so it's always present here in practice; the fallback
    // just satisfies the type without a non-null assertion.
    const staticPath = asset.path ?? { nodes: [], closed: false };
    const result = cutPath(staticPath, segmentIndex, t);
    if (result.kind === 'noop') return; // degenerate/boundary cut: silent — the click just didn't land

    const scope = selectActiveScope(s);
    // Captured pre-cut (dropTrimAndDash strips these below): a cut re-parameterizes the path's
    // 0..1 arc, so a pre-existing trim/dashOffsetTrack is silently dropped rather than left
    // pointing at the wrong arc — surface that as an info toast alongside the successful commit.
    const hadTrimOrDash = !!(obj.trim || obj.dashOffsetTrack);

    if (result.kind === 'opened') {
      // Reuse setPathData's non-morph helpers verbatim (primitive-detach: a node edit detaches
      // any parametric primitive spec, stripping its now-orphaned param tracks in the same
      // commit) — but NOT its commit, since trim/dashOffsetTrack also need dropping here (a cut
      // re-parameterizes the path's 0..1 arc; setPathData doesn't touch trim/dash at all), so this
      // composes its own single commit instead of calling setPathData.
      const nextAsset: VectorAsset = { ...asset, path: result.path, primitive: undefined };
      const nextObj: SceneObject = { ...dropTrimAndDash(obj), tracks: omitPrimitiveTracks(obj.tracks) };
      // Anchor untouched: the node SET is unchanged (same nodes, just reordered/reopened), so the
      // static bbox a 'fraction' anchor resolves against doesn't move — no re-pin needed here.
      const withAsset = { ...project, assets: project.assets.map((a) => (a.id === asset.id ? nextAsset : a)) };
      get().commit(replaceObjectInScene(withAsset, scope, nextObj));
      set({ selectedNodeIndex: null }); // node indices are invalidated by the reorder
      if (hadTrimOrDash) get().pushToast('info', 'Trim/dash animation removed — path re-parameterized.');
      return;
    }

    // split: the original object becomes piece `a` (identity kept, path replaced, nodes left in
    // ORIGINAL local coords — no re-normalization to a new bbox origin); piece `b` is a brand new
    // asset + object. Compose ONE commit the same way createSymbol/booleanOp do: write the active
    // scene's objects[] via withSceneObjects, then layer the assets[] change on top of that result.
    //
    // Anchor pinning (position exactness): resolve the ORIGINAL object's anchor point ONCE, before
    // the cut, in local coords, from the pre-cut STATIC path (pathBounds(asset.path) — no
    // animation considered; the anchor is a structural/local-space property, not a per-frame one).
    // BOTH pieces get anchorMode:'absolute' at that point. If left as 'fraction', each piece's
    // OWN (smaller) bbox would re-derive a DIFFERENT fraction-relative point, silently moving the
    // rotate/scale pivot — visibly wrong the moment either piece is rotated or scaled.
    const anchorPoint =
      obj.anchorMode === 'fraction'
        ? (() => {
            const box = pathBounds(staticPath);
            return { x: box.x + obj.anchorX * box.width, y: box.y + obj.anchorY * box.height };
          })()
        : { x: obj.anchorX, y: obj.anchorY };

    const aAsset: VectorAsset = { ...asset, path: result.a, primitive: undefined };
    const objA: SceneObject = { ...dropTrimAndDash(obj), anchorMode: 'absolute', anchorX: anchorPoint.x, anchorY: anchorPoint.y };

    // Style deep-copied (piece b gets its own asset, not a shared reference); trim/dashOffsetTrack
    // simply never set on the fresh object (createSceneObject's default has neither) — naturally
    // absent, matching piece a's explicit drop. Transform tracks/motionPath/repeat copied verbatim
    // (piece b moves exactly like the original did).
    const assetB = createVectorAsset('path', { path: result.b, style: structuredClone(asset.style) });
    const objB = createSceneObject(assetB.id, {
      name: `${obj.name} cut`,
      zOrder: nextZOrder(activeObjects),
      anchorMode: 'absolute',
      anchorX: anchorPoint.x,
      anchorY: anchorPoint.y,
      base: { ...obj.base },
      // Deep-cloned (not a shallow `{...obj.tracks}`) so piece b's keyframe arrays are fully
      // independent of piece a's — the same rigor duplicateObject (engine) applies when it clones
      // an object for a copy, avoiding any latent shared-array mutation bug between the two pieces.
      tracks: structuredClone(obj.tracks),
      ...(obj.motionPath ? { motionPath: structuredClone(obj.motionPath) } : {}),
      ...(obj.repeat ? { repeat: { ...obj.repeat } } : {}),
    });

    const nextObjects = [...activeObjects.map((o) => (o.id === obj.id ? objA : o)), objB];
    // Two-step composition (createSymbol/booleanOp precedent): write objects into the correct
    // scope FIRST (root/scene/symbol), THEN layer the assets[] change on top of THAT result — not
    // the original project.assets, which would silently discard the scoped objects write when the
    // scope is a symbol (its updated objects[] lives inside project.assets itself).
    let nextProject = withSceneObjects(project, scope, nextObjects);
    nextProject = {
      ...nextProject,
      assets: [...nextProject.assets.map((a) => (a.id === asset.id ? aAsset : a)), assetB],
    };
    get().commit(nextProject);
    // Boolean-result convention: surface the op's product (piece b, the newest) as the active
    // selection while keeping both pieces selected.
    set({
      selectedObjectId: objB.id,
      selectedObjectIds: [objA.id, objB.id],
      ...NO_KEYFRAME_SELECTION,
      selectedNodeIndex: null,
    });
    if (hadTrimOrDash) get().pushToast('info', 'Trim/dash animation removed — path re-parameterized.');
  },
  outlineStroke() {
    const s = get();
    const project = s.history.present;
    const activeObjects = selectActiveObjects(s);
    const obj = activeObjects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return; // nothing selected: nothing to gate against — silent, like cutSelectedPathAt

    // Lock cascades from a parent group — checked against the ACTIVE scope's objects, like
    // cutSelectedPathAt. NOTE: unlike scissors, a GROUPED path (obj.parentId) is otherwise
    // allowed — outlining doesn't split the object, so the group's membership is unaffected.
    const outlineLockById = new Map(activeObjects.map((o) => [o.id, o]));
    if (isLockedInTree(obj, outlineLockById)) {
      get().pushToast('error', "Can't outline a locked path.");
      return;
    }

    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector' || asset.shapeType !== 'path') {
      get().pushToast('error', 'Select a path to outline.');
      return;
    }
    if (asset.style.stroke === 'none' || asset.style.strokeWidth <= 0) {
      get().pushToast('error', 'Add a stroke to outline.');
      return;
    }
    // A structural offset can't be expressed across a shape-morph's keyframes (same rule as
    // cutSelectedPathAt's shapeTrack gate).
    if (obj.shapeTrack && obj.shapeTrack.length > 0) {
      get().pushToast('error', "Can't outline a morphing path.");
      return;
    }
    // What happens to existing holes has no v1 answer — block until released (mirrors the
    // scissors compoundRings gate).
    if (asset.compoundRings && asset.compoundRings.length > 0) {
      get().pushToast('error', 'Release compound shapes before outlining.');
      return;
    }
    // A live-boolean RESULT's path is derived every frame from its operands — not editable here.
    if (obj.boolean) {
      get().pushToast('error', "Can't outline a boolean result.");
      return;
    }
    // An operand consumed by a live boolean isn't reachable on stage via the group-atomic click
    // path, but a directly-set selection can still name it (mirrors cutSelectedPathAt).
    if (activeObjects.some((o) => o.boolean?.operandIds.includes(obj.id))) {
      get().pushToast('error', 'Release the boolean before outlining.');
      return;
    }

    // Pure effect (asset+obj -> next asset+obj, anchor pinning, dropped-animation flag) lives in
    // @savig/engine's computeOutlineStrokeEffect — the ONE place shared with @savig/core's
    // outlineStrokePath builder, so the two call sites can't drift on that semantics. This op
    // owns only its gates (above) and scope/commit (below).
    const effect = computeOutlineStrokeEffect(obj, asset, s.time);
    if (!effect) return; // degenerate offset (e.g. a zero-length path) — silent no-op
    const { nextAsset, nextObj, hadDroppedAnimation } = effect;

    const scope = selectActiveScope(s);
    const withAsset = { ...project, assets: project.assets.map((a) => (a.id === asset.id ? nextAsset : a)) };
    get().commit(replaceObjectInScene(withAsset, scope, nextObj));
    set({ selectedNodeIndex: null }); // node indices are invalidated by the new offset geometry
    if (hadDroppedAnimation) get().pushToast('info', 'Stroke/fill animation removed — converted to a filled shape.');
  },
  blendSelected(count, easing) {
    const s = get();
    const project = s.history.present;
    const activeObjects = selectActiveObjects(s);
    const ids = s.selectedObjectIds;
    if (ids.length !== 2) {
      get().pushToast('error', 'Select 2 vector paths to blend.');
      return;
    }
    const o1 = activeObjects.find((o) => o.id === ids[0]);
    const o2 = activeObjects.find((o) => o.id === ids[1]);
    if (!o1 || !o2) {
      get().pushToast('error', 'Select 2 vector paths to blend.');
      return;
    }
    // Lock cascades from a parent group — checked against the ACTIVE scope's objects, like
    // outlineStroke/cutSelectedPathAt. isBlendEligible checks lock FIRST (mutating-action rule).
    const lockById = new Map(activeObjects.map((o) => [o.id, o]));
    if (!isBlendEligible(o1, project, activeObjects, lockById) || !isBlendEligible(o2, project, activeObjects, lockById)) {
      get().pushToast('error', 'Select 2 vector paths to blend.');
      return;
    }
    // A = the LOWER-zOrder operand, B = the higher — selection CLICK ORDER is irrelevant
    // (design decision: blend direction follows stacking, not selection gesture order).
    const [objA, objB] = o1.zOrder <= o2.zOrder ? [o1, o2] : [o2, o1];

    const time = snapToFrame(s.time, project.meta.fps);
    // world space (active scene) — booleanOp precedent (groupSymbolSlice.ts): worldChain's
    // parentGroupOf walk resolves ancestor groups against `objects`, which must be the ACTIVE
    // scene's objects (activeObjects), not root `project.objects` — inside a symbol edit
    // session a wrapping group lives in the symbol asset's objects[], not the root.
    const steps = computeBlendSteps({ ...project, objects: activeObjects }, objA, objB, { count, easing, time });
    if (!steps) {
      get().pushToast('error', "Can't blend these paths.");
      return;
    }

    const scope = selectActiveScope(s);
    const z = nextZOrder(activeObjects);
    const newObjects: SceneObject[] = [];
    const newAssets: VectorAsset[] = [];
    // Placement math (bbox-normalize, asset/obj shape, naming/zOrder/fraction-anchor/base) is
    // the SAME 5 operations blendPaths (build.ts) uses — shared via @savig/engine's
    // materializeBlendStep so the two call sites can't drift (task 1 hardening).
    steps.forEach((step, i) => {
      const { asset, obj } = materializeBlendStep(step, i, z);
      newAssets.push(asset);
      newObjects.push(obj);
    });

    // Two-step composition (createSymbol/booleanOp/cutSelectedPathAt precedent): write objects
    // into the correct scope FIRST (root/scene/symbol), THEN layer the assets[] change on top of
    // THAT result — not the original project.assets, which would silently discard the scoped
    // objects write when the scope is a symbol (its updated objects[] lives inside project.assets
    // itself).
    let nextProject = withSceneObjects(project, scope, [...activeObjects, ...newObjects]);
    nextProject = { ...nextProject, assets: [...nextProject.assets, ...newAssets] };
    get().commit(nextProject);
    get().selectObjects(newObjects.map((o) => o.id));
  },
  addShapeKeyframe() {
    const s = get();
    const project = s.history.present;
    const ctx = selectedPathCtx(get);
    if (!ctx) return;
    const { obj } = ctx;
    const time = snapToFrame(s.time, project.meta.fps);
    // Seed from the shape currently shown/edited (shared resolver), so the keyframe
    // captures exactly what the overlay displays.
    const current = selectEditablePath(s) ?? { nodes: [], closed: false };
    const shapeTrack = upsertShapeKeyframe(obj.shapeTrack ?? [], { time, path: current, easing: 'linear' });
    // The FIRST shape keyframe flips sampleObject to its morph-wins branch (sample.ts:64):
    // an object that had animated primitive-param tracks (sides/starPoints/innerRatio/
    // primitiveRotation/cornerRadius) now has them permanently shadowed by the shapeTrack —
    // orphaned dead weight that would otherwise silently keep inflating computeProjectDuration
    // (omitPrimitiveTracks precedent, store-internals.ts:753 — same detach-strips-tracks pattern
    // setPathData's non-morph branch already uses).
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack, tracks: omitPrimitiveTracks(obj.tracks) }));
  },
  removeShapeKeyframe() {
    const s = get();
    const project = s.history.present;
    const ctx = selectedPathCtx(get);
    if (!ctx) return;
    const { obj, asset } = ctx;
    const track = obj.shapeTrack;
    if (!track || track.length === 0) return;
    const time =
      s.selectedShapeKeyframe && s.selectedShapeKeyframe.objectId === obj.id
        ? s.selectedShapeKeyframe.time
        : snapToFrame(s.time, project.meta.fps);
    const remaining = removeShapeKeyframeAt(track, time);
    if (remaining.length === track.length) {
      // Nothing at that time (e.g. a stale selection after undo) — clear it so the
      // timeline stops highlighting a keyframe that no longer matches.
      if (s.selectedShapeKeyframe) set({ selectedShapeKeyframe: null });
      return;
    }
    if (remaining.length === 0) {
      // Write the currently-shown shape back into the base so it does not jump.
      const snapshot = samplePath(track, time);
      const nextAsset = { ...asset, path: snapshot };
      const withAsset = { ...project, assets: project.assets.map((a) => (a.id === asset.id ? nextAsset : a)) };
      get().commit(replaceObjectInScene(withAsset, selectActiveScope(s), { ...obj, shapeTrack: undefined }));
    } else {
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack: remaining }));
    }
    set({ selectedShapeKeyframe: null });
  },
  removeSelectedColorKeyframe() {
    const s = get();
    const ref = s.selectedColorKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    const track = obj?.colorTracks?.[ref.property];
    if (!obj || !track) return;
    const next = removeColorKeyframeAt(track, ref.time);
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, colorTracks: { ...obj.colorTracks, [ref.property]: next } }));
    set({ selectedColorKeyframe: null });
  },
  selectGradientKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedGradientKeyframe: ref,
      selectedNodeIndex: null,
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId] } : {}),
    });
  },
  removeSelectedGradientKeyframe() {
    const s = get();
    const ref = s.selectedGradientKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    const track = obj?.gradientTracks?.[ref.property];
    if (!obj || !track) return;
    const next = removeGradientKeyframeAt(track, ref.time);
    // Collapse an emptied track to absent so the static gradient takes over again
    // (matches setVectorGradient's clear-both branch and the spec's track-absence rule).
    const gradientTracks = { ...obj.gradientTracks, [ref.property]: next };
    if (next.length === 0) delete gradientTracks[ref.property];
    get().commit(
      replaceObjectInScene(project, selectActiveScope(s), {
        ...obj,
        gradientTracks: Object.keys(gradientTracks).length > 0 ? gradientTracks : undefined,
      }),
    );
    set({ selectedGradientKeyframe: null });
  },
  setStrokeDasharray(dasharray) {
    if (dasharray !== undefined) {
      get().setVectorStyle({ strokeDasharray: dasharray });
      return;
    }
    // Clearing the dash also clears the (now-meaningless) offset animation, so an
    // orphan dashOffsetTrack can't keep inflating computeProjectDuration.
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector') return;
    const withAssets = {
      ...project,
      assets: project.assets.map((a) =>
        a.id === asset.id ? { ...asset, style: { ...asset.style, strokeDasharray: undefined } } : a,
      ),
    };
    get().commit(replaceObjectInScene(withAssets, selectActiveScope(s), { ...obj, dashOffsetTrack: undefined }));
    set({ selectedDashKeyframe: null });
  },
  setStrokeDashoffset(value) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    if (!s.autoKey) {
      get().setVectorStyle({ strokeDashoffset: value });
      return;
    }
    const time = snapToFrame(s.time, project.meta.fps);
    const existing = obj.dashOffsetTrack ?? [];
    // Preserve an existing keyframe's easing so editing the offset doesn't reset it.
    const priorEasing = existing.find((k) => Math.abs(k.time - time) < KF_EPS)?.easing ?? 'linear';
    const next = upsertKeyframe(existing, createKeyframe(time, value, { easing: priorEasing }));
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, dashOffsetTrack: next }));
  },
  drawOn() {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector') return;
    const t0 = snapToFrame(s.time, project.meta.fps);
    const t1 = snapToFrame(s.time + 1, project.meta.fps);
    // Trim-based draw-on (supersedes the dash [1,1] mechanism): per-object, no shared-asset
    // style mutation. Any existing dash pattern is cleared in the SAME commit so the trim
    // isn't dead behind the dash-wins render guard; the stale dashOffsetTrack goes with it.
    const hadDash = !!asset.style.strokeDasharray && asset.style.strokeDasharray.length > 0;
    const withAssets = hadDash
      ? {
          ...project,
          assets: project.assets.map((a) =>
            a.id === asset.id ? { ...asset, style: { ...asset.style, strokeDasharray: undefined, strokeDashoffset: undefined } } : a,
          ),
        }
      : project;
    const trim: TrimPath = { start: 0, end: 1, offset: 0, endTrack: [createKeyframe(t0, 0), createKeyframe(t1, 1)] };
    get().commit(replaceObjectInScene(withAssets, selectActiveScope(s), { ...obj, trim, dashOffsetTrack: undefined }));
    set({ selectedDashKeyframe: null, selectedTrimKeyframe: null });
  },
  selectDashKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedDashKeyframe: ref,
      selectedNodeIndex: null,
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId] } : {}),
    });
  },
  removeSelectedDashKeyframe() {
    const s = get();
    const ref = s.selectedDashKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    if (!obj?.dashOffsetTrack) return;
    const next = removeKeyframeAt(obj.dashOffsetTrack, ref.time);
    get().commit(
      replaceObjectInScene(project, selectActiveScope(s), { ...obj, dashOffsetTrack: next.length > 0 ? next : undefined }),
    );
    set({ selectedDashKeyframe: null });
  },
  setTrim(prop, value) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector') return;
    if (asset.style.strokeDasharray && asset.style.strokeDasharray.length > 0) return; // dash wins
    const v = Math.min(1, Math.max(0, value));
    const cur: TrimPath = obj.trim ?? { start: 0, end: 1, offset: 0 };
    const trackKey = TRIM_TRACK_KEYS[prop];
    if (s.autoKey) {
      const time = snapToFrame(s.time, project.meta.fps);
      const existing = cur[trackKey] ?? [];
      // Preserve an existing keyframe's easing so editing the value doesn't reset it.
      const priorEasing = existing.find((k) => Math.abs(k.time - time) < KF_EPS)?.easing ?? 'linear';
      const next = upsertKeyframe(existing, createKeyframe(time, v, { easing: priorEasing }));
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, trim: { ...cur, [trackKey]: next } }));
      return;
    }
    get().commit(
      replaceObjectInScene(project, selectActiveScope(s), { ...obj, trim: normalizeTrim({ ...cur, [prop]: v }) }),
    );
  },
  selectTrimKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedTrimKeyframe: ref,
      selectedNodeIndex: null,
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId] } : {}),
    });
  },
  removeSelectedTrimKeyframe() {
    const s = get();
    const ref = s.selectedTrimKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    const trackKey = TRIM_TRACK_KEYS[ref.prop];
    const track = obj?.trim?.[trackKey];
    if (!obj || !obj.trim || !track) return;
    const next = removeKeyframeAt(track, ref.time);
    const trim = normalizeTrim({ ...obj.trim, [trackKey]: next.length > 0 ? next : undefined });
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, trim }));
    set({ selectedTrimKeyframe: null });
  },
  selectRemapKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedRemapKeyframe: ref,
      selectedNodeIndex: null,
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId] } : {}),
    });
  },
  removeSelectedRemapKeyframe() {
    const s = get();
    const ref = s.selectedRemapKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    if (!obj?.symbolTimeTrack) return;
    const next = removeKeyframeAt(obj.symbolTimeTrack, ref.time);
    get().commit(
      replaceObjectInScene(project, selectActiveScope(s), { ...obj, symbolTimeTrack: next.length > 0 ? next : undefined }),
    );
    set({ selectedRemapKeyframe: null });
  },
  addMotionPath(objectId, path) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === objectId);
    if (!obj) return;
    const t0 = snapToFrame(s.time, project.meta.fps);
    const t1 = snapToFrame(s.time + 1, project.meta.fps);
    const progress = [createKeyframe(t0, 0), createKeyframe(t1, 1)];
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, motionPath: { path, orient: false, progress } }));
  },
  removeMotionPath(objectId) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === objectId);
    if (!obj?.motionPath) return;
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, motionPath: undefined }));
  },
  setMotionPathOrient(objectId, orient) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === objectId);
    if (!obj?.motionPath) return;
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, motionPath: { ...obj.motionPath, orient } }));
  },
  setMotionProgress(value) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj?.motionPath || !s.autoKey) return;
    const time = snapToFrame(s.time, project.meta.fps);
    const progress = upsertKeyframe(obj.motionPath.progress, createKeyframe(time, value));
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, motionPath: { ...obj.motionPath, progress } }));
  },
  selectProgressKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedProgressKeyframe: ref,
      selectedNodeIndex: null,
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId] } : {}),
    });
  },
  removeSelectedProgressKeyframe() {
    const s = get();
    const ref = s.selectedProgressKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    if (!obj?.motionPath) return;
    const progress = removeKeyframeAt(obj.motionPath.progress, ref.time);
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, motionPath: { ...obj.motionPath, progress } }));
    set({ selectedProgressKeyframe: null });
  },
  bindTextPath(pathObjectId) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) {
      get().pushToast('error', 'Select a text object to attach to a path.');
      return;
    }
    // Lock cascades from a parent group (M4 lock-cascade helper) — a mutating op, so it must gate
    // on lock, checked against the ACTIVE scope's objects. NOTE: the bind TARGET being locked is
    // NOT gated — binding is a read-only reference to the target, not a mutation of it.
    const bindLockById = new Map(objects.map((o) => [o.id, o]));
    if (isLockedInTree(obj, bindLockById)) {
      get().pushToast('error', "Can't attach a locked object.");
      return;
    }
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'text') {
      get().pushToast('error', 'Select a text object to attach to a path.');
      return;
    }
    const target = objects.find((o) => o.id === pathObjectId);
    const targetAsset = target ? project.assets.find((a) => a.id === target.assetId) : undefined;
    if (!target || target.boolean || !targetAsset || targetAsset.kind !== 'vector' || targetAsset.shapeType !== 'path') {
      get().pushToast('error', "Can't attach — target must be a plain path.");
      return;
    }
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, textPath: { pathObjectId, startOffset: 0 } }));
  },
  unbindTextPath() {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    // Lock cascades from a parent group (M4 lock-cascade helper) — a mutating op, so it must gate
    // on lock, checked against the ACTIVE scope's objects, before the "is it even bound" check.
    const unbindLockById = new Map(objects.map((o) => [o.id, o]));
    if (isLockedInTree(obj, unbindLockById)) {
      get().pushToast('error', "Can't detach a locked object.");
      return;
    }
    if (!obj.textPath) return;
    // delete (not destructuring-exclusion) keeps both textPath and the orphaned track byte-clean
    // absent — omitPrimitiveTracks precedent — without naming an unused destructured binding.
    const tracks = { ...obj.tracks };
    delete tracks.textPathOffset;
    const next: SceneObject = { ...obj, tracks };
    delete next.textPath;
    get().commit(replaceObjectInScene(project, selectActiveScope(s), next));
  },
  setTextAnimator(patch, preset) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    const asset = obj ? s.history.present.assets.find((a) => a.id === obj.assetId) : undefined;
    if (!obj || obj.isGroup || asset?.kind !== 'text') return;
    if (isLockedInTree(obj, new Map(objects.map((o) => [o.id, o])))) {
      get().pushToast('error', "Can't animate a locked object.");
      return;
    }
    let next: SceneObject;
    if (patch === null && preset === undefined) {
      if (!obj.textAnimator) return;
      next = { ...obj };
      delete next.textAnimator;
    } else {
      let base: Partial<TextAnimator> = obj.textAnimator ?? {};
      if (preset !== undefined) {
        const p = TEXT_ANIMATOR_PRESETS[preset];
        if (!p) return;
        base = { start: obj.textAnimator?.start ?? snapToFrame(s.time, s.history.present.meta.fps), ...structuredClone(p.animator) };
      }
      const fields = patch ?? {};
      const merged = { start: 0, by: 'char', stagger: 0.05, duration: 0.3, ...base, ...fields, from: { ...(base.from ?? {}), ...(fields.from ?? {}) } } as Record<string, unknown>;
      for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
      if (!isTextAnimator(merged)) {
        get().pushToast('error', 'Text animation needs times of 0 or more.');
        return;
      }
      if (JSON.stringify(merged) === JSON.stringify(obj.textAnimator ?? null)) return;
      next = { ...obj, textAnimator: merged };
    }
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), next));
  },
  setTextPathOffset(value) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    // Lock cascades from a parent group (M4 lock-cascade helper) — a mutating op, so it must gate
    // on lock, checked against the ACTIVE scope's objects, before the "is it even bound" check.
    const offsetLockById = new Map(objects.map((o) => [o.id, o]));
    if (isLockedInTree(obj, offsetLockById)) {
      get().pushToast('error', "Can't edit path offset on a locked object.");
      return;
    }
    if (!obj.textPath) return; // no-op unless bound
    if (!Number.isFinite(value)) return;
    if (s.autoKey) {
      const time = snapToFrame(s.time, project.meta.fps);
      const existing = obj.tracks.textPathOffset ?? [];
      const priorEasing = existing.find((k) => Math.abs(k.time - time) < KF_EPS)?.easing ?? 'linear';
      const next = upsertKeyframe(existing, createKeyframe(time, value, { easing: priorEasing }));
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, textPathOffset: next } }));
      return;
    }
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, textPath: { ...obj.textPath, startOffset: value } }));
  },
  setTextAssetFields(patch) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    // Lock cascades from a parent group (M4 lock-cascade helper) — a mutating op, so it must gate
    // on lock, checked against the ACTIVE scope's objects, FIRST (bindTextPath/setTextPathOffset
    // precedent), before resolving the asset.
    const lockById = new Map(objects.map((o) => [o.id, o]));
    if (isLockedInTree(obj, lockById)) {
      get().pushToast('error', "Can't edit a locked object.");
      return;
    }
    const project = s.history.present;
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'text') return; // silent guard — setVectorStyle/Color/Gradient precedent
    const next: TextAsset = { ...asset, ...patch };
    for (const k of Object.keys(patch) as (keyof typeof patch)[]) if (patch[k] === undefined) delete next[k];
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === asset.id ? next : a)) });
  },
  selectShapeKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedShapeKeyframe: ref,
      // Selecting a keyframe focuses its object; clear any stale node selection
      // (consistent with selectObject), since it may belong to a different object.
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId], selectedNodeIndex: null } : {}),
    });
  },
  selectColorKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedColorKeyframe: ref,
      selectedNodeIndex: null,
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId] } : {}),
    });
  },
  deleteSelectedNode() {
    const s = get();
    const idx = s.selectedNodeIndex;
    if (idx == null) return;
    const path = selectActiveRingPath(s);
    if (!path) return;
    const next = deleteNodeAt(path, idx);
    if (next === path) return; // 2-node floor: nothing removed -> don't desync nodeEasings or commit a no-op
    get().setRingPathData(s.selectedNodeRing, next, { index: idx, op: 'delete' });
    set({ selectedNodeIndex: null });
  },
  insertNode(ring, segmentIndex, t) {
    const s = get();
    const path = selectEditableRings(s)[ring];
    if (!path) return;
    get().setRingPathData(ring, insertNodeAt(path, segmentIndex, t), { index: segmentIndex + 1, op: 'insert' });
    set({ selectedNodeIndex: segmentIndex + 1, selectedNodeRing: ring });
  },
  toggleSelectedNodeSmooth() {
    const s = get();
    if (s.selectedNodeIndex == null) return;
    const path = selectActiveRingPath(s);
    if (!path) return;
    get().setRingPathData(s.selectedNodeRing, toggleSmooth(path, s.selectedNodeIndex));
  },
  joinSelectedNode() {
    const s = get();
    if (s.selectedNodeIndex == null) return;
    const path = selectActiveRingPath(s);
    if (!path) return;
    get().setRingPathData(s.selectedNodeRing, joinHandle(path, s.selectedNodeIndex));
  },
  breakSelectedNode() {
    // Handles are independent in the data model; "break" makes future handle drags
    // non-mirrored. The mirror choice is decided at drag time by handle collinearity
    // (see usePathTools), so no path mutation is needed here.
  },
  selectNode(index, ring = 0) {
    set({ selectedNodeIndex: index, selectedNodeRing: ring });
  },
  selectObject(id) {
    // Selecting anything else closes a text that was open for typing.
    if (get().textEdit && get().textEdit!.objectId !== id) set({ textEdit: null });
    set({ selectedObjectId: id, selectedObjectIds: id ? [id] : [], ...NO_KEYFRAME_SELECTION, selectedNodeIndex: null, selectedAudioTrackId: null, selectedAudioClipId: null });
  },
  toggleObjectSelection(id) {
    const ids = get().selectedObjectIds;
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    set({ selectedObjectIds: next, selectedObjectId: next.at(-1) ?? null, ...NO_KEYFRAME_SELECTION, selectedNodeIndex: null, selectedAudioTrackId: null, selectedAudioClipId: null });
  },
  selectObjects(ids) {
    if (get().textEdit && !(ids.length === 1 && ids[0] === get().textEdit!.objectId)) set({ textEdit: null });
    set({ selectedObjectIds: [...ids], selectedObjectId: ids.at(-1) ?? null, ...NO_KEYFRAME_SELECTION, selectedNodeIndex: null, selectedAudioTrackId: null, selectedAudioClipId: null });
  },

  // Grouping, nested symbols, asset library & boolean ops (./slices/groupSymbolSlice).
  ...createGroupSymbolSlice(set, get),

  setProperty(property, value) {
    get().setProperties({ [property]: value });
  },
  setProperties(updates) {
    const s = get();
    const objects = selectActiveObjects(s); // root, or the symbol scene in edit mode (slice 47 edit-mode)
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj || lockedInScene(objects, obj)) return; // lock cascades from a parent group
    if (!obj.isGroup && !s.autoKey) return; // normal objects edit through keyframes (auto-key); a group: keyframe when auto-key on, base when off (45d)
    const time = snapToFrame(s.time, s.history.present.meta.fps);
    get().commitActiveScene(objects.map((o) => (o.id === obj.id ? applyObjectTransform(obj, updates, time, s.autoKey) : o)));
  },
  setSymbolTiming(partial) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const cur = obj.symbolTime ?? { startOffset: 0, loop: false, speed: 1 };
    const pc = partial.playCount !== undefined ? Math.max(0, Math.floor(partial.playCount)) : cur.playCount;
    const ph = partial.phase !== undefined ? Math.max(0, partial.phase) : cur.phase;
    const next: SymbolTiming = {
      startOffset: Math.max(0, partial.startOffset ?? cur.startOffset),
      loop: partial.loop ?? cur.loop,
      speed: Math.max(1e-3, partial.speed ?? cur.speed),
      // Only carry pingPong when truthy so the field stays absent by default (set false turns it off,
      // since `false ?? cur` is false); keeps existing symbolTime objects byte-clean.
      ...((partial.pingPong ?? cur.pingPong) ? { pingPong: true } : {}),
      // Only carry playCount when > 0 so the field stays absent by default (0 clears -> loop forever).
      ...(pc && pc > 0 ? { playCount: pc } : {}),
      // Only carry phase when > 0 so the field stays absent by default (0 clears -> start at frame 0).
      ...(ph && ph > 0 ? { phase: ph } : {}),
    };
    get().commitActiveScene(objects.map((o) => (o.id === obj.id ? { ...o, symbolTime: next } : o)));
  },
  setRepeat(partial) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj || !canRepeat(obj, s.history.present.assets)) return;
    const base: RepeatSpec = obj.repeat ?? REPEAT_DEFAULTS;
    const merged: RepeatSpec = { ...base, ...partial };
    // A non-finite field rejects the WHOLE write (repeat unchanged) — normalizeRepeat would
    // otherwise fold that into "undefined" (disable), which is only correct for count<=1.
    const finite = [merged.count, merged.dx, merged.dy, merged.rotate, merged.scale, merged.stagger].every(Number.isFinite);
    if (!finite) return;
    const next = normalizeRepeat(merged); // clamps count/scale/stagger; count<=1 -> undefined (disable)
    get().commitActiveScene(objects.map((o) => (o.id === obj.id ? { ...o, repeat: next } : o)));
  },
  toggleRepeat() {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj || !canRepeat(obj, s.history.present.assets)) return;
    const next = obj.repeat ? undefined : normalizeRepeat(REPEAT_DEFAULTS);
    get().commitActiveScene(objects.map((o) => (o.id === obj.id ? { ...o, repeat: next } : o)));
  },
  toggleSymbolTimeRemap() {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    let next: SceneObject;
    if (obj.symbolTimeTrack && obj.symbolTimeTrack.length > 0) {
      next = { ...obj };
      delete next.symbolTimeTrack; // disable -> back to the constant remap (or identity)
    } else {
      const asset = s.history.present.assets.find((a) => a.id === obj.assetId);
      const d = asset && asset.kind === 'symbol' ? symbolEffectiveDuration(asset) : 0;
      const track = d > 0 ? [createKeyframe(0, 0), createKeyframe(d, d)] : [createKeyframe(0, 0)];
      next = { ...obj, symbolTimeTrack: track };
    }
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), next));
  },
  setSymbolTimeRemap(value) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const t = snapToFrame(s.time, s.history.present.meta.fps);
    const track = upsertKeyframe(obj.symbolTimeTrack ?? [], createKeyframe(t, value));
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), { ...obj, symbolTimeTrack: track }));
  },
  setSymbolDuration(symId, duration) {
    const s = get();
    const project = s.history.present;
    const sym = project.assets.find((a) => a.id === symId);
    if (!sym || sym.kind !== 'symbol') return;
    const d = Math.max(0, duration); // 0 = auto/intrinsic; negatives clamp to 0
    if (sym.duration === d) return; // no-op -> no spurious commit
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === symId ? { ...a, duration: d } : a)) });
  },
  setStageSize(width, height) {
    const s = get();
    const project = s.history.present;
    const w = Math.round(Math.max(1, width));
    const h = Math.round(Math.max(1, height));
    // Active scope shares selectActiveSymbolAsset with activeSceneDims / the inspector VM, so the
    // resized artboard is always the same frame those report (root meta, or the edited symbol).
    const sym = selectActiveSymbolAsset(s);
    if (sym) {
      if (sym.width === w && sym.height === h) return; // no-op -> no commit
      get().commit({
        ...project,
        assets: project.assets.map((a) => (a.id === sym.id ? { ...a, width: w, height: h } : a)),
      });
      return;
    }
    if (project.meta.width === w && project.meta.height === h) return; // no-op -> no commit
    get().commit({ ...project, meta: { ...project.meta, width: w, height: h } });
  },
  setSymbolClip(symId, clip) {
    const s = get();
    const project = s.history.present;
    const sym = project.assets.find((a) => a.id === symId);
    if (!sym || sym.kind !== 'symbol') return;
    if ((sym.clip ?? false) === clip) return; // no-op -> no spurious commit
    // When disabling, set clip to undefined (JSON.stringify omits undefined-valued properties,
    // so the serialized project is byte-identical to one that never had the field).
    const next = clip ? { ...sym, clip: true as const } : { ...sym, clip: undefined };
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === symId ? next : a)) });
  },
  setSymbolScale9(symId, grid) {
    const project = get().history.present;
    const sym = project.assets.find((a) => a.id === symId);
    if (!sym || sym.kind !== 'symbol') return;
    // The grid is measured in the symbol's CONTENT box (content keeps its authored coordinates),
    // refit on every change so it follows edits made inside the symbol.
    const content = sceneContentAABB(sym.objects, project.assets, 0);
    const box = content
      ? { x: content.minX, y: content.minY, width: content.maxX - content.minX, height: content.maxY - content.minY }
      : { x: 0, y: 0, width: sym.width, height: sym.height };
    let nextGrid: Scale9Grid | undefined;
    if (grid === null) nextGrid = undefined;
    else if (grid === true) nextGrid = sym.scale9 ? normalizeScale9({ ...sym.scale9, ...box }, box.width, box.height) : defaultScale9(box);
    else nextGrid = normalizeScale9({ ...(sym.scale9 ?? defaultScale9(box)), ...grid, ...box }, box.width, box.height);
    if (grid !== null && !nextGrid) {
      get().pushToast('error', `${sym.name} is too small for 9-slice scaling.`);
      return;
    }
    const same = (a?: Scale9Grid, b?: Scale9Grid) =>
      a === b ||
      (!!a && !!b && (['left', 'top', 'right', 'bottom', 'x', 'y', 'width', 'height'] as const).every((k) => a[k] === b[k]));
    if (same(sym.scale9, nextGrid)) return; // no-op -> no spurious commit
    const next: SymbolAsset = { ...sym };
    if (nextGrid) next.scale9 = nextGrid;
    else delete next.scale9;
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === symId ? next : a)) });
  },
  setInstanceFreeze(freeze) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    // Clear the field entirely when false (keep serialized JSON byte-clean).
    const next: SceneObject = freeze
      ? { ...obj, freezeFirstFrame: true }
      : { ...obj, freezeFirstFrame: undefined };
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), next));
  },
  setInstanceTint(tint) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    // Clear the field entirely when undefined (keep serialized JSON byte-clean).
    const next: SceneObject = tint !== undefined
      ? { ...obj, tint }
      : { ...obj, tint: undefined };
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), next));
  },
  setAnchor(anchorX, anchorY) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, anchorX, anchorY }));
  },
  setVectorStyle(updates) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector') return;
    const next = { ...asset, style: { ...asset.style, ...updates } };
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === asset.id ? next : a)) });
  },
  setVectorGradient(property, gradient) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const asset = project.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector') return;
    const styleKey = property === 'fill' ? 'fillGradient' : 'strokeGradient';

    if (gradient === undefined) {
      // Switch to solid paint: clear BOTH the static gradient (asset) and any animated track (object).
      const nextStyle = { ...asset.style, [styleKey]: undefined };
      const withAssets = {
        ...project,
        assets: project.assets.map((a) => (a.id === asset.id ? { ...asset, style: nextStyle } : a)),
      };
      const gradientTracks = { ...obj.gradientTracks };
      delete gradientTracks[property];
      const nextObj = {
        ...obj,
        gradientTracks: Object.keys(gradientTracks).length > 0 ? gradientTracks : undefined,
      };
      get().commit(replaceObjectInScene(withAssets, selectActiveScope(s), nextObj));
      set({ selectedGradientKeyframe: null });
      return;
    }

    if (!s.autoKey) {
      get().setVectorStyle({ [styleKey]: gradient });
      return;
    }
    const time = snapToFrame(s.time, project.meta.fps);
    const existing = obj.gradientTracks?.[property] ?? [];
    // Preserve the easing already on a keyframe at this time: a stop edit fires
    // setVectorGradient on every change, and hardcoding 'linear' would silently
    // wipe an easing the user set via the EasingEditor.
    const priorEasing = existing.find((k) => Math.abs(k.time - time) < KF_EPS)?.easing ?? 'linear';
    const next = upsertGradientKeyframe(existing, { time, gradient, easing: priorEasing });
    const gradientTracks = { ...obj.gradientTracks, [property]: next };
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, gradientTracks }));
  },
  setVectorColor(property, value) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    if (!s.autoKey) {
      get().setVectorStyle({ [property]: value });
      return;
    }
    const time = snapToFrame(s.time, project.meta.fps);
    const next = upsertColorKeyframe(obj.colorTracks?.[property] ?? [], { time, value, easing: 'linear' });
    const colorTracks = { ...obj.colorTracks, [property]: next };
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, colorTracks }));
  },
  copyStyle() {
    const s = get();
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return;
    const asset = s.history.present.assets.find((a) => a.id === obj.assetId);
    if (!asset || asset.kind !== 'vector') return;
    set({ styleClipboard: captureStyle(s, obj, asset) });
  },
  pasteStyle() {
    const s = get();
    if (!s.styleClipboard) return;
    const next = applyStyleToSelection(s, s.styleClipboard);
    if (next) get().commit(next);
  },
  applyStyleFrom(sourceObjectId) {
    const s = get();
    const source = selectActiveObjects(s).find((o) => o.id === sourceObjectId);
    if (!source) return;
    const asset = s.history.present.assets.find((a) => a.id === source.assetId);
    if (!asset || asset.kind !== 'vector') return;
    const captured = captureStyle(s, source, asset);
    if (s.selectedObjectIds.length === 0) {
      set({ styleClipboard: captured });
      return;
    }
    const next = applyStyleToSelection(s, captured);
    if (next) get().commit(next);
  },
  nudgeSelected(dx, dy) {
    if (!dx && !dy) return;
    const s = get();
    const time = snapToFrame(s.time, s.history.present.meta.fps);
    // Move EVERY selected non-locked object by (dx,dy) in a SINGLE commit (slice 37). A
    // a group keyframes when auto-key is on (animatable, 45d), else writes base; a normal
    // object keyframes at the playhead (needs auto-key). Writes the ACTIVE scene (edit mode).
    let objects = selectActiveObjects(s);
    const nudgeLockById = new Map(objects.map((o) => [o.id, o])); // lock topology is loop-invariant
    let changed = false;
    const selectedSet = new Set(s.selectedObjectIds);
    for (const id of s.selectedObjectIds) {
      const obj = objects.find((o) => o.id === id);
      if (!obj || isLockedInTree(obj, nudgeLockById)) continue; // lock cascades from a parent group
      if (!obj.isGroup && !s.autoKey) continue;
      // Layer parenting (roadmap 20): a follower moving with its selected parent moves once, and a
      // follower's x / y live in its parent's space, so the stage move is turned into it.
      if (obj.followId && followsAnyOf(objects, obj, selectedSet)) continue;
      const local = obj.followId && followsInChain(objects, obj)
        ? stageDeltaToParentSpace(ancestorLinks(objects, obj, time, s.history.present.assets), dx, dy)
        : { x: dx, y: dy };
      const state = sampleObject(obj, time);
      const partial: Partial<Record<AnimatableProperty, number>> = {};
      if (local.x) partial.x = state.x + local.x;
      if (local.y) partial.y = state.y + local.y;
      objects = objects.map((o) => (o.id === id ? applyObjectTransform(obj, partial, time, s.autoKey) : o));
      changed = true;
    }
    if (changed) get().commitActiveScene(objects);
  },
  setObjectsTransforms(updates) {
    const s = get();
    if (updates.length === 0) return;
    const time = snapToFrame(s.time, s.history.present.meta.fps);
    // Write x/y/scaleX/scaleY/rotation for several objects in ONE commit (group transform;
    // slice 40/41). A group keyframes when auto-key is on (45d), else writes base; a normal
    // object keyframes (needs auto-key). Writes the ACTIVE scene (edit mode).
    let objects = selectActiveObjects(s);
    const xfLockById = new Map(objects.map((o) => [o.id, o])); // lock topology is loop-invariant
    let changed = false;
    for (const u of updates) {
      const obj = objects.find((o) => o.id === u.id);
      if (!obj || isLockedInTree(obj, xfLockById)) continue; // lock cascades from a parent group
      if (!obj.isGroup && !s.autoKey) continue;
      const partial: Partial<Record<AnimatableProperty, number>> = {};
      if (u.x !== undefined) partial.x = u.x;
      if (u.y !== undefined) partial.y = u.y;
      if (u.scaleX !== undefined) partial.scaleX = u.scaleX;
      if (u.scaleY !== undefined) partial.scaleY = u.scaleY;
      if (u.rotation !== undefined) partial.rotation = u.rotation;
      objects = objects.map((o) => (o.id === u.id ? applyObjectTransform(obj, partial, time, s.autoKey) : o));
      changed = true;
    }
    if (changed) get().commitActiveScene(objects);
  },
  alignSelected(edge) {
    const updates = alignItemsUpdates(get(), (items) => computeAlign(items, edge));
    if (updates.length) get().setObjectsTransforms(updates);
  },
  distributeSelected(axis) {
    const updates = alignItemsUpdates(get(), (items) => computeDistribute(items, axis));
    if (updates.length) get().setObjectsTransforms(updates);
  },
  distributeCentersSelected(axis) {
    const updates = alignItemsUpdates(get(), (items) => computeDistributeCenters(items, axis));
    if (updates.length) get().setObjectsTransforms(updates);
  },
  distributeSpacingSelected(axis, gap) {
    const updates = alignItemsUpdates(get(), (items) => computeDistributeSpacing(items, axis, gap));
    if (updates.length) get().setObjectsTransforms(updates);
  },
  centerOnCanvas() {
    const { width, height } = activeSceneDims(get());
    const updates = alignItemsUpdates(get(), (items) => computeCenterOnFrame(items, width, height));
    if (updates.length) get().setObjectsTransforms(updates);
  },
  alignToCanvas(edge) {
    const { width, height } = activeSceneDims(get());
    const updates = alignItemsUpdates(get(), (items) => computeAlignToFrame(items, edge, width, height));
    if (updates.length) get().setObjectsTransforms(updates);
  },
  selectKeyframe(ref) {
    set({
      ...NO_KEYFRAME_SELECTION,
      selectedKeyframe: ref,
      // See selectShapeKeyframe: focus the keyframe's object, drop stale node selection.
      ...(ref ? { selectedObjectId: ref.objectId, selectedObjectIds: [ref.objectId], selectedNodeIndex: null } : {}),
    });
  },
  removeSelectedKeyframe() {
    const s = get();
    const ref = s.selectedKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    if (!obj) return;
    const track = obj.tracks[ref.property] ?? [];
    const next = removeKeyframeAt(track, ref.time);
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, [ref.property]: next } }));
    set({ selectedKeyframe: null });
  },
  setSelectedKeyframeEasing(easing) {
    const s = get();
    const project = s.history.present;
    if (s.selectedProgressKeyframe) {
      const ref = s.selectedProgressKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      if (!obj?.motionPath) return;
      const progress = obj.motionPath.progress.map((k) =>
        Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k,
      );
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, motionPath: { ...obj.motionPath, progress } }));
      return;
    }
    if (s.selectedColorKeyframe) {
      const ref = s.selectedColorKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      const track = obj?.colorTracks?.[ref.property];
      if (!obj || !track) return;
      const next = track.map((k) => (Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k));
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, colorTracks: { ...obj.colorTracks, [ref.property]: next } }));
      return;
    }
    if (s.selectedGradientKeyframe) {
      const ref = s.selectedGradientKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      const track = obj?.gradientTracks?.[ref.property];
      if (!obj || !track) return;
      const next = track.map((k) => (Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k));
      get().commit(
        replaceObjectInScene(project, selectActiveScope(s), { ...obj, gradientTracks: { ...obj.gradientTracks, [ref.property]: next } }),
      );
      return;
    }
    if (s.selectedDashKeyframe) {
      const ref = s.selectedDashKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      if (!obj?.dashOffsetTrack) return;
      const next = obj.dashOffsetTrack.map((k) =>
        Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k,
      );
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, dashOffsetTrack: next }));
      return;
    }
    if (s.selectedTrimKeyframe) {
      const ref = s.selectedTrimKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      const trackKey = TRIM_TRACK_KEYS[ref.prop];
      const track = obj?.trim?.[trackKey];
      if (!obj || !obj.trim || !track) return;
      const next = track.map((k) => (Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k));
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, trim: { ...obj.trim, [trackKey]: next } }));
      return;
    }
    if (s.selectedFilterKeyframe) {
      const ref = s.selectedFilterKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      const track = obj?.filterTracks?.[ref.key];
      if (!obj || !track) return;
      const next = track.map((k) => (Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k));
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, filterTracks: { ...obj.filterTracks, [ref.key]: next } }));
      return;
    }
    if (s.selectedRemapKeyframe) {
      const ref = s.selectedRemapKeyframe;
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      if (!obj?.symbolTimeTrack) return;
      const next = obj.symbolTimeTrack.map((k) =>
        Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k,
      );
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, symbolTimeTrack: next }));
      return;
    }
    if (s.selectedShapeKeyframe) {
      const ref = s.selectedShapeKeyframe;
      // Every branch of this function routes to the active scene (the shape branch since phase 9;
      // the progress/scalar/color/gradient/dash branches since the in-symbol timeline-keyframe slice).
      const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
      if (!obj?.shapeTrack) return;
      const shapeTrack = obj.shapeTrack.map((k) =>
        Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k,
      );
      get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack }));
      return;
    }
    const ref = s.selectedKeyframe;
    if (!ref) return;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    const track = obj?.tracks[ref.property];
    if (!obj || !track) return;
    const next = track.map((k) => (Math.abs(k.time - ref.time) < KF_EPS ? { ...k, easing } : k));
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, [ref.property]: next } }));
  },
  setSelectedKeyframeRotationMode(mode) {
    const s = get();
    const ref = s.selectedKeyframe;
    if (!ref || ref.property !== 'rotation') return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    const track = obj?.tracks.rotation;
    if (!obj || !track) return;
    const next = track.map((k) => (Math.abs(k.time - ref.time) < KF_EPS ? { ...k, rotationMode: mode } : k));
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, tracks: { ...obj.tracks, rotation: next } }));
  },
  setSelectedShapeKeyframeMorph(mode) {
    const s = get();
    const ref = s.selectedShapeKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    if (!obj?.shapeTrack) return;
    const shapeTrack = obj.shapeTrack.map((k) =>
      Math.abs(k.time - ref.time) < KF_EPS ? { ...k, morph: mode } : k,
    );
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack }));
  },
  setSelectedShapeKeyframeCorrespondence(correspondence) {
    const s = get();
    const ref = s.selectedShapeKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    if (!obj?.shapeTrack) return;
    const shapeTrack = obj.shapeTrack.map((k) =>
      Math.abs(k.time - ref.time) < KF_EPS ? { ...k, correspondence } : k,
    );
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack }));
  },
  setSelectedNodeEasing(easing) {
    const s = get();
    if (s.selectedNodeRing !== 0) return; // compound rings have no per-node easings
    const idx = s.selectedNodeIndex;
    if (idx == null) return;
    const edited = selectEditedShapeKeyframe(s);
    if (!edited || idx >= edited.kf.path.nodes.length) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj?.shapeTrack) return;
    const arr = (edited.kf.nodeEasings ?? []).slice();
    arr[idx] = easing as Easing;
    const nodeEasings = arr.some((e) => e != null) ? arr : undefined;
    const shapeTrack = obj.shapeTrack.map((k, i) => (i === edited.index ? { ...k, nodeEasings } : k));
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack }));
  },
  enterCorrespondenceEdit() {
    set({ correspondenceEditing: true });
  },
  exitCorrespondenceEdit() {
    set({ correspondenceEditing: false });
  },
  setCorrespondenceLink(aIndex, bIndex) {
    const s = get();
    const ref = s.selectedShapeKeyframe;
    if (!ref) return;
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === ref.objectId);
    if (!obj?.shapeTrack) return;
    const idx = obj.shapeTrack.findIndex((k) => Math.abs(k.time - ref.time) < KF_EPS);
    if (idx < 0 || idx >= obj.shapeTrack.length - 1) return;
    const from = obj.shapeTrack[idx].path;
    const to = obj.shapeTrack[idx + 1].path;
    if (aIndex < 0 || aIndex >= from.nodes.length || bIndex < 0 || bIndex >= to.nodes.length) return;
    const cur =
      obj.shapeTrack[idx].correspondence ??
      identityCorrespondence(from.nodes.length, to.nodes.length);
    const next = cur.slice();
    next[aIndex] = bIndex;
    const shapeTrack = obj.shapeTrack.map((k, i) =>
      i === idx ? { ...k, correspondence: next } : k,
    );
    get().commit(replaceObjectInScene(project, selectActiveScope(s), { ...obj, shapeTrack }));
  },

  // Scene lifecycle actions (./slices/scenesSlice).
  ...createScenesSlice(set, get),

  // Multitrack audio: mixer lanes + clip timing/fades (./slices/audioSlice).
  ...createAudioSlice(set, get),

  // M9 interactivity/scripting: behaviors + variables + preview mode (./slices/interactionsSlice).
  ...createInteractionsSlice(set, get),

  // M10 cloud session + project link (./slices/cloudSlice).
  ...createCloudSlice(set, get),
  ...createFrameLayerSlice(set, get),
  ...createMaskSlice(set, get),
  ...createButtonSlice(set, get),
  ...createKeySelectionSlice(set, get),
  ...createGuidesSlice(set, get),
  ...createNotesSlice(set, get),
  ...createLibraryFolderSlice(set, get),
  ...createSwatchSlice(set, get),
  ...createSpraySlice(set, get),
  ...createLipSyncSlice(set, get),
  ...createDriverSlice(set, get),
  ...createTextEditSlice(set, get),
  ...createFindSlice(set, get),
  ...createOutlineSlice(set, get),
  ...createUserCommandsSlice(set, get),
  ...createFilterSlice(set, get),
  ...createFilterPresetSlice(set, get),
  ...createPublishSlice(set, get),
  ...createEaseSlice(set, get),
  ...createBitmapFillSlice(set, get),
  ...createDocumentTabsSlice(set, get),
  ...createMagicWandSlice(set, get),
  ...createPinWarpSlice(set, get),
  ...createWeightPaintSlice(set, get),
  ...createBrushLibrarySlice(set, get),
  ...createLibrarySlice(set, get),
  ...createShapeModifySlice(set, get),
  ...createMotionClipSlice(set, get),
  ...createPlayRangeSlice(set, get),
  ...createA11ySlice(set, get),
  ...createCaptionsSlice(set, get),
  ...createBoneSlice(set, get),
  ...createCameraSlice(set, get),

  // Transport, view & tool preferences, and toasts (./slices/transportPrefsSlice).
  ...createTransportPrefsSlice(set, get),
}));

/** "Name" of an object in the active scope, for toasts (falls back to its id). */
function objectLabel(s: EditorState, id: string): string {
  const o = selectActiveObjects(s).find((x) => x.id === id);
  return `"${o?.name ?? id}"`;
}
