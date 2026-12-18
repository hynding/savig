// Transport (play/seek/step), view & tool preferences, and toasts. These actions are
// self-contained: they read/write transient view state and never mutate the document
// except seek's duration clamp. Extracted verbatim from store.ts (no behavior change).
import { isSymmetryMode, SYMMETRY_MAX_COPIES, SYMMETRY_MIN_COPIES } from '@savig/engine';
import { snapToFrame, newId, PENCIL_MODES, frameDrawingsInSpan, isLockedInTree, MAX_INK_WIDTH } from '@savig/engine';
import type { SceneObject } from '@savig/engine';
import { SYMBOL_EDIT_TOOLS, TIMELINE_ZOOM_MAX, TIMELINE_ZOOM_MIN, TIMELINE_ZOOM_STEPS, type SliceCreator } from '../store-internals';
import { selectActiveObjects, selectEditDuration } from '../selectors';
import { DEFAULT_WORKSPACE, deleteNamedWorkspace, findNamedWorkspace, movePanel, normalizeSavedWorkspaces, normalizeWorkspace, nudgePanel, resizeWorkspace, saveNamedWorkspace, togglePanel, workspacePreset } from '../workspace';

/** Hidden itself or under a hidden group. */
function isHiddenInTree(o: SceneObject, byId: Map<string, SceneObject>): boolean {
  const seen = new Set<string>();
  for (let n: SceneObject | undefined = o; n && !seen.has(n.id); n = n.parentId ? byId.get(n.parentId) : undefined) {
    seen.add(n.id);
    if (n.hidden) return true;
  }
  return false;
}

type TransportPrefsKeys =
  | 'seek' | 'setPlaying' | 'toggleAutoKey' | 'toggleSnap' | 'setSnapEnabled'
  | 'toggleGrid' | 'setGridSize' | 'toggleFrame' | 'toggleGraphEditor' | 'toggleHistoryPanel' | 'setWorkspace' | 'togglePanel' | 'movePanel' | 'nudgePanel' | 'resizeWorkspace' | 'resetWorkspace' | 'applyWorkspacePreset' | 'saveWorkspaceAs' | 'applySavedWorkspace' | 'deleteSavedWorkspace' | 'setSavedWorkspaces' | 'setTimelineZoom' | 'stepTimelineZoom' | 'toggleOnionSkin' | 'setEditMultipleFrames' | 'setMultiFrameRange' | 'selectFramesInRange' | 'stepFrame' | 'setTheme'
  | 'setZoom' | 'setPan' | 'setActiveTool' | 'setPolygonSides' | 'setStarPoints'
  | 'setStarInnerRatio' | 'setPrimitiveCornerRadius' | 'setBrushSize' | 'setBrushSmoothing'
  | 'setBrushTaperIn' | 'setBrushTaperOut' | 'setBrushSymmetry' | 'setBrushUsePressure' | 'setPencilMode' | 'setPencilWidth' | 'setPencilColor' | 'setBucketColor' | 'setInkColor' | 'setInkWidth' | 'setEraserSize' | 'setLassoMode'
  | 'setPenDrafting' | 'requestCancelPen' | 'pushToast' | 'dismissToast';

export const createTransportPrefsSlice: SliceCreator<TransportPrefsKeys> = (set, get) => ({
  seek(time, opts) {
    const duration = selectEditDuration(get());
    const clamped = Math.min(Math.max(0, time), duration > 0 && !opts?.pastEnd ? duration : Number.MAX_VALUE);
    set({ time: clamped });
  },
  setPlaying(playing) {
    set({ playing });
  },
  toggleAutoKey() {
    set({ autoKey: !get().autoKey });
  },
  toggleSnap() {
    set({ snapEnabled: !get().snapEnabled });
  },
  setSnapEnabled(b) {
    set({ snapEnabled: b });
  },
  toggleGrid() {
    set({ gridEnabled: !get().gridEnabled });
  },
  setGridSize(n) {
    set({ gridSize: Math.max(1, Math.round(n)) }); // ≥1px, integer lattice
  },
  toggleFrame() {
    set({ frameEnabled: !get().frameEnabled });
  },
  toggleGraphEditor() {
    set({ graphEditorOpen: !get().graphEditorOpen });
  },
  toggleHistoryPanel() {
    set({ historyPanelOpen: !get().historyPanelOpen });
  },
  setWorkspace(layout) {
    const next = normalizeWorkspace(layout);
    if (JSON.stringify(next) !== JSON.stringify(get().workspace)) set({ workspace: next });
  },
  togglePanel(id, visible) {
    set({ workspace: togglePanel(get().workspace, id, visible) });
  },
  movePanel(id, column, index) {
    set({ workspace: movePanel(get().workspace, id, column, index) });
  },
  nudgePanel(id, by) {
    set({ workspace: nudgePanel(get().workspace, id, by) });
  },
  resizeWorkspace(key, px) {
    set({ workspace: resizeWorkspace(get().workspace, key, px) });
  },
  resetWorkspace() {
    set({ workspace: DEFAULT_WORKSPACE });
  },
  applyWorkspacePreset(id) {
    const preset = workspacePreset(id);
    if (preset) get().setWorkspace(preset.layout);
  },
  saveWorkspaceAs(name) {
    const next = saveNamedWorkspace(get().savedWorkspaces, name, get().workspace);
    if (JSON.stringify(next) !== JSON.stringify(get().savedWorkspaces)) set({ savedWorkspaces: next });
  },
  applySavedWorkspace(name) {
    const w = findNamedWorkspace(get().savedWorkspaces, name);
    if (w) get().setWorkspace(w.layout);
  },
  deleteSavedWorkspace(name) {
    const next = deleteNamedWorkspace(get().savedWorkspaces, name);
    if (next.length !== get().savedWorkspaces.length) set({ savedWorkspaces: next });
  },
  setSavedWorkspaces(list) {
    const next = normalizeSavedWorkspaces(list);
    if (JSON.stringify(next) !== JSON.stringify(get().savedWorkspaces)) set({ savedWorkspaces: next });
  },
  setTimelineZoom(zoom) {
    if (!Number.isFinite(zoom)) return;
    set({ timelineZoom: Math.min(TIMELINE_ZOOM_MAX, Math.max(TIMELINE_ZOOM_MIN, zoom)) });
  },
  stepTimelineZoom(direction) {
    // Next ladder rung strictly past the current zoom (a wheel-zoomed value between rungs snaps
    // to the neighbouring rung in that direction); stays put at either end.
    const z = get().timelineZoom;
    const next = direction > 0 ? TIMELINE_ZOOM_STEPS.find((v) => v > z + 1e-9) : [...TIMELINE_ZOOM_STEPS].reverse().find((v) => v < z - 1e-9);
    if (next !== undefined) set({ timelineZoom: next });
  },
  setEditMultipleFrames(on) {
    if (!on) {
      set({ multiFrame: null });
      return;
    }
    const s = get();
    const fps = s.history.present.meta.fps;
    const frames = Math.max(1, Math.ceil(selectEditDuration(s) * fps - 1e-6));
    set({ multiFrame: { first: 1, last: frames } });
  },
  setMultiFrameRange(first, last) {
    if (!get().multiFrame || !Number.isFinite(first) || !Number.isFinite(last)) return;
    const a = Math.max(1, Math.round(Math.min(first, last)));
    const b = Math.max(1, Math.round(Math.max(first, last)));
    set({ multiFrame: { first: a, last: b } });
  },
  selectFramesInRange() {
    const s = get();
    const fps = s.history.present.meta.fps;
    const range = s.multiFrame ?? { first: 1, last: Math.max(1, Math.ceil(selectEditDuration(s) * fps - 1e-6)) };
    const objects = selectActiveObjects(s);
    const byId = new Map(objects.map((o) => [o.id, o] as const));
    const inRange = frameDrawingsInSpan(objects, (range.first - 1) / fps, range.last / fps);
    // The drawings themselves: direct children of a frame layer (what a Stage click selects).
    const ids = objects
      .filter((o) => inRange.has(o.id) && !!o.parentId && !!byId.get(o.parentId)?.frames)
      .filter((o) => !isLockedInTree(o, byId) && !isHiddenInTree(o, byId))
      .map((o) => o.id);
    if (ids.length === 0) {
      s.pushToast('info', 'No frame-by-frame drawings in those frames.');
      return;
    }
    s.selectObjects(ids);
  },
  toggleOnionSkin() {
    set({ onionSkin: !get().onionSkin });
  },
  stepFrame(direction) {
    const project = get().history.present;
    const frame = 1 / project.meta.fps;
    get().seek(snapToFrame(get().time + direction * frame, project.meta.fps));
  },
  setTheme(theme) {
    set({ theme });
  },
  setZoom(zoom) {
    set({ zoom: Math.min(8, Math.max(0.1, zoom)) });
  },
  setPan(pan) {
    set({ pan });
  },
  setActiveTool(tool) {
    if (get().editPath.length > 0 && !SYMBOL_EDIT_TOOLS.has(tool)) return; // edit mode: select/create tools + node ok; motion gated (deferred)
    // The correspondence overlay only renders in the node tool; leaving the node tool
    // hides it, so clear the edit flag too (keeps the "Edit links" toggle consistent).
    set(tool === 'node' ? { activeTool: tool } : { activeTool: tool, correspondenceEditing: false });
    // The camera tool looks through the camera: object selection (and its handles) steps aside.
    if (tool === 'camera') get().selectObjects([]);
  },
  setPolygonSides(n) {
    set({ polygonSides: Math.max(3, Math.floor(n)) });
  },
  setStarPoints(n) {
    set({ starPoints: Math.max(2, Math.floor(n)) });
  },
  setStarInnerRatio(r) {
    set({ starInnerRatio: Math.min(0.99, Math.max(0.01, r)) });
  },
  setPrimitiveCornerRadius(n) {
    set({ primitiveCornerRadius: Math.max(0, Number.isFinite(n) ? n : 0) });
  },
  setBrushSize(n) {
    set({ brushSize: Math.max(1, n) });
  },
  setBrushSmoothing(r) {
    set({ brushSmoothing: Math.min(1, Math.max(0, r)) });
  },
  setBrushTaperIn(n) {
    set({ brushTaperIn: Math.min(0.5, Math.max(0, n)) });
  },
  setBrushTaperOut(n) {
    set({ brushTaperOut: Math.min(0.5, Math.max(0, n)) });
  },
  setBrushSymmetry(patch) {
    const cur = get().brushSymmetry;
    const next = { ...cur };
    if (patch.mode !== undefined && (patch.mode === 'off' || isSymmetryMode(patch.mode))) next.mode = patch.mode;
    if (patch.copies !== undefined && Number.isFinite(patch.copies)) next.copies = Math.min(SYMMETRY_MAX_COPIES, Math.max(SYMMETRY_MIN_COPIES, Math.round(patch.copies)));
    if (patch.angle !== undefined && Number.isFinite(patch.angle)) next.angle = ((patch.angle % 360) + 360) % 360;
    if (patch.cx !== undefined) next.cx = patch.cx === null || !Number.isFinite(patch.cx) ? null : patch.cx;
    if (patch.cy !== undefined) next.cy = patch.cy === null || !Number.isFinite(patch.cy) ? null : patch.cy;
    set({ brushSymmetry: next });
  },
  setBucketColor(color) {
    // Stored as #rrggbb (what a colour input shows); #rgb is expanded.
    if (/^#[0-9a-fA-F]{6}$/.test(color)) set({ bucketColor: color.toLowerCase() });
    else if (/^#[0-9a-fA-F]{3}$/.test(color)) set({ bucketColor: `#${[...color.slice(1)].map((c) => c + c).join('')}`.toLowerCase() });
  },
  setInkColor(color) {
    if (/^#[0-9a-fA-F]{6}$/.test(color)) set({ inkColor: color.toLowerCase() });
    else if (/^#[0-9a-fA-F]{3}$/.test(color)) set({ inkColor: `#${[...color.slice(1)].map((c) => c + c).join('')}`.toLowerCase() });
  },
  setInkWidth(width) {
    if (Number.isFinite(width)) set({ inkWidth: Math.min(MAX_INK_WIDTH, Math.max(0.1, width)) });
  },
  setEraserSize(size) {
    if (Number.isFinite(size)) set({ eraserSize: Math.min(500, Math.max(1, size)) });
  },
  setLassoMode(mode) {
    if (mode === 'freehand' || mode === 'polygon' || mode === 'wand') set({ lassoMode: mode });
  },
  setBrushUsePressure(b) {
    set({ brushUsePressure: b });
  },
  setPencilMode(mode) {
    if ((PENCIL_MODES as readonly string[]).includes(mode)) set({ pencilMode: mode });
  },
  setPencilWidth(n) {
    if (Number.isFinite(n)) set({ pencilWidth: Math.min(100, Math.max(0.25, n)) });
  },
  setPencilColor(color) {
    // Stored as #rrggbb like the bucket colour; #rgb is expanded.
    if (/^#[0-9a-fA-F]{6}$/.test(color)) set({ pencilColor: color.toLowerCase() });
    else if (/^#[0-9a-fA-F]{3}$/.test(color)) set({ pencilColor: `#${[...color.slice(1)].map((c) => c + c).join('')}`.toLowerCase() });
  },
  setPenDrafting(drafting) {
    set({ penDrafting: drafting });
  },
  requestCancelPen() {
    set({ cancelPenRequested: get().cancelPenRequested + 1 });
  },
  pushToast(kind, message, action) {
    set({ toasts: [{ id: newId(), kind, message, ...(action ? { action } : {}) }, ...get().toasts] });
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
});
