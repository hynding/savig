// Framework-neutral view-model + intents for the Timeline panel (slice 4, task 2). Mirrors
// packages/ui-core/src/viewmodels/inspector.ts: `timelineViewModel` is a PURE function
// `EditorState -> TimelineVM` covering every store-derived value `Timeline.tsx` used to compute
// inline — track/lane rows, per-keyframe selection flags, lock-aware gating (own lock vs.
// ancestor-cascade lock), audio-lane data, header toggle state — so it would read identically
// if the panel were rewritten in Svelte or Vue. `timelineIntents` are thin wrappers around store
// actions — no logic beyond dispatch.
//
// Deliberately NOT extracted (left in Timeline.tsx):
//  - Playhead-scrub and keyframe-drag POINTER handling (`scrub`, `startKeyframeDrag`, the
//    `pointermove`/`pointerup` window listeners). This becomes an L2 controller in slice 5 —
//    extracting it now would be premature and risks entangling pointer state with this VM.
//  - Pixel positioning (`timeToX`/`xToTime`/`PX_PER_SECOND` from `Timeline/scale.ts`). That
//    scale lives in an app-local module `@savig/ui-core` is not allowed to import (only
//    `@savig/engine`, `@savig/interaction`, `@savig/editor-state`) — the VM exposes raw `time`
//    values (playhead, each keyframe, each audio clip) and the component maps them to pixels
//    exactly as it did before this refactor.
import { clipPlays, FILTER_PARAMS, filterTrackKey, frameKeySpans, isExposedAt, isLockedInTree, sceneMarkers, spanContains, TRIM_TRACK_KEYS } from '@savig/engine';
import type { AnimatableProperty, AudioClip, CameraAxis, AudioFilter, Easing, Keyframe, SceneObject, TrimProperty } from '@savig/engine';
import { modifierLabel } from './inspector';
import { activeAudioClips, CAMERA_AXES, selectActiveAssetId, selectActiveObjects, selectActiveSceneId, selectActiveSceneCamera, selectEditDuration, selectTargetFrameLayer } from '@savig/editor-state';
import type {
  CameraKeyframeRef,
  ColorKeyframeRef,
  DashKeyframeRef,
  EditorState,
  FilterKeyframeRef,
  GradientKeyframeRef,
  KeyframeRef,
  KeySelection,
  ProgressKeyframeRef,
  RemapKeyframeRef,
  ShapeKeyframeRef,
  TrimKeyframeRef,
} from '@savig/editor-state';
import { buildLockIndex } from './lockIndex';

export interface TimelineKeyframeVM {
  time: number;
  selected: boolean;
}

export interface TimelineScalarTrackVM {
  property: AnimatableProperty;
  keyframes: TimelineKeyframeVM[];
}

export interface TimelineColorTrackVM {
  property: 'fill' | 'stroke';
  keyframes: TimelineKeyframeVM[];
}

export interface TimelineTrimTrackVM {
  prop: TrimProperty;
  keyframes: TimelineKeyframeVM[];
}

/** One lane per animated filter param (filters spec 2026-11-13). */
export interface TimelineFilterTrackVM {
  /** Track key `${filterId}.${param}` (the store's FilterKeyframeRef.key). */
  key: string;
  /** Read-only label, e.g. "glow blur" (with "#2" when the kind repeats in the stack). */
  label: string;
  keyframes: TimelineKeyframeVM[];
}

/** One keyframe of a frame-by-frame layer's strip (spec 2026-11-07 §Timeline). */
export interface TimelineFrameKeyVM {
  id: string;
  /** Start (inclusive, seconds). */
  time: number;
  /** End of its exposure (exclusive): the next key's start, or the layer's `end`. */
  end: number;
  /** True when no object is filed under this key (hollow dot); false = filled dot. */
  blank: boolean;
  label?: string;
  /** True when this key is the one exposed at the playhead. */
  current: boolean;
  /** Present (true) when the key carries a shape tween into the next key (spec 2026-11-13). */
  tween?: true;
}

/** The frame strip a frame-by-frame layer row draws instead of property lanes. */
export interface TimelineFrameLayerVM {
  keys: TimelineFrameKeyVM[];
  end: number;
  /** True when the layer is the F5/F6/F7 target (it, or a drawing in it, is selected). */
  targeted: boolean;
}

function modifierSummary(obj: SceneObject): string | null {
  const parts = Object.entries(obj.modifiers ?? {}).flatMap(([p, m]) => {
    const label = modifierLabel(p, obj);
    return [m?.wiggle ? `${label} wiggle` : '', m?.loop ? `${label} ${m.loop === 'pingpong' ? 'ping-pong' : 'loop'}` : ''].filter(Boolean);
  });
  return parts.length ? parts.join(' · ') : null;
}

export interface TimelineRowVM {
  id: string;
  name: string;
  /** The object's OWN lock — row dimming mirrors the Layers lock toggle, NOT the cascade. */
  ownLocked: boolean;
  /** Own lock OR an ancestor group's lock (cascade) — gates label click + keyframe interaction. */
  locked: boolean;
  selected: boolean;
  scalarTracks: TimelineScalarTrackVM[];
  shapeKeyframes: TimelineKeyframeVM[];
  colorTracks: TimelineColorTrackVM[];
  gradientTracks: TimelineColorTrackVM[];
  dashKeyframes: TimelineKeyframeVM[];
  /** One lane per trim prop (start/end/offset) that has at least one keyframe. */
  trimTracks: TimelineTrimTrackVM[];
  progressKeyframes: TimelineKeyframeVM[];
  remapKeyframes: TimelineKeyframeVM[];
  /** One lane per filter-param track with keyframes, in stack then param order. */
  filterTracks: TimelineFilterTrackVM[];
  /** Present only on a frame-by-frame layer row: its frame strip. */
  frameLayer?: TimelineFrameLayerVM;
  /** Frame-by-frame layers this row sits inside, nearest first (empty for ordinary rows). The
   *  component keeps such rows collapsed under their layer until it is expanded. */
  frameOwnerIds: string[];
  /** False when a frame layer above hides this row's object at the playhead (another key's
   *  drawing). Always true for rows outside frame layers. */
  exposed: boolean;
  /** Multi-keyframe selection (spec 2026-11-19-key-selection): this row is in the key range. */
  inKeySelection: boolean;
  /** Property modifiers (spec 2026-11-16-property-modifiers) as a short summary for a badge,
   *  e.g. "Rotation wiggle · X ping-pong"; null when the object has none. */
  modifiers: string | null;
}

export interface TimelineAudioClipVM {
  id: string;
  assetId: string;
  startTime: number;
  duration: number;
  inPoint: number;
  outPoint: number;
  fadeIn: number;
  fadeOut: number;
  /** Sound sync (roadmap 19); 'stream' when the clip has none. */
  sync: 'event' | 'start' | 'stop' | 'stream';
  /** Plays back to back (1 = once); 0 when it loops to the timeline's end. */
  plays: number;
  /** True for the clip the Inspector's Sound section edits. */
  selected: boolean;
}

/** One mixer lane. `id: null` = the implicit DEFAULT lane (a clip with no, or a dangling,
 *  trackId) — emitted FIRST, and only when it has clips or no tracks exist at all (an empty
 *  project shows one lane, not zero). Every other entry mirrors `audioTracks[]` in order. */
export interface TimelineAudioTrackVM {
  id: string | null;
  name: string;
  gain: number;
  muted: boolean;
  solo: boolean;
  pan: number;
  clips: TimelineAudioClipVM[];
  /** True when this lane is the selected mixer lane (task 5). The default lane (`id: null`) is
   *  never selectable — always false, regardless of `selectedAudioTrackId`. */
  selected: boolean;
}

/** The Camera row (spec 2026-11-18-camera-tool): one lane of keys per animated axis. */
export interface TimelineCameraVM {
  tracks: { axis: CameraAxis; label: string; keyframes: TimelineKeyframeVM[] }[];
  /** Shake/loop summary for the badge, e.g. "Zoom wiggle"; null when there are none. */
  modifiers: string | null;
}

const CAMERA_AXIS_LABEL: Record<CameraAxis, string> = { x: 'X', y: 'Y', zoom: 'Zoom', rotation: 'Rotation' };

function cameraRowVM(s: EditorState): TimelineCameraVM | null {
  if (selectActiveAssetId(s) !== null) return null;
  const cam = selectActiveSceneCamera(s);
  if (!cam) return null;
  const sel = s.selectedCameraKeyframe;
  const tracks = CAMERA_AXES.filter((a) => (cam.tracks[a]?.length ?? 0) > 0).map((axis) => ({
    axis,
    label: `Camera ${CAMERA_AXIS_LABEL[axis]}`,
    keyframes: cam.tracks[axis]!.map((k) => ({ time: k.time, selected: sel?.axis === axis && sel.time === k.time })),
  }));
  const parts = CAMERA_AXES.flatMap((a) => {
    const m = cam.modifiers?.[a];
    return [m?.wiggle ? `${CAMERA_AXIS_LABEL[a]} wiggle` : '', m?.loop ? `${CAMERA_AXIS_LABEL[a]} ${m.loop === 'pingpong' ? 'ping-pong' : 'loop'}` : ''].filter(Boolean);
  });
  return { tracks, modifiers: parts.length ? parts.join(' · ') : null };
}

export interface TimelineVM {
  time: number;
  fps: number;
  duration: number;
  rows: TimelineRowVM[];
  /** The active view's camera row; null when there is no camera (or inside a symbol). */
  camera: TimelineCameraVM | null;
  /** Flat clip list (compat — some callers just want "every audio clip"). */
  audioClips: TimelineAudioClipVM[];
  /** Per-lane view: the default lane (if applicable) first, then one per `audioTracks[]`. */
  audioTracks: TimelineAudioTrackVM[];
  autoKey: boolean;
  onionSkin: boolean;
  /** Edit Multiple Frames range (1-based frames), or null when off (roadmap 16). */
  multiFrame: { first: number; last: number } | null;
  /** Loop playback range (roadmap 19): 1-based frames, or null when off. */
  playRange: { first: number; last: number } | null;
  /** Frame-by-frame keys show thumbnails of their drawings (roadmap 19). */
  frameThumbnails: boolean;
  snapEnabled: boolean;
  gridEnabled: boolean;
  gridSize: number;
  /** Timeline horizontal zoom (multiplier on 100 px/s). */
  timelineZoom: number;
  frameEnabled: boolean;
  graphEditorOpen: boolean;
  /** At least one object is selected (motion presets act on the selection). */
  hasSelection: boolean;
  /** The multi-keyframe selection's time range, or null (spec 2026-11-19-key-selection). */
  keySelection: { start: number; end: number } | null;
  /** Named markers on the active timeline (roadmap 15 slice 7); none inside a symbol. */
  markers: Array<{ id: string; time: number; label: string }>;
}

export function timelineViewModel(s: EditorState): TimelineVM {
  const time = s.time;
  const fps = s.history.present.meta.fps;
  const objects = selectActiveObjects(s);
  // Inside a symbol the lanes hold the symbol's own sounds (roadmap 19).
  const audioClips = activeAudioClips(s).clips;
  const lockById = buildLockIndex(objects);
  const selectedObjectId = s.selectedObjectId;
  const {
    selectedKeyframe,
    selectedShapeKeyframe,
    selectedColorKeyframe,
    selectedGradientKeyframe,
    selectedDashKeyframe,
    selectedTrimKeyframe,
    selectedProgressKeyframe,
    selectedRemapKeyframe,
    selectedFilterKeyframe,
  } = s;

  const byId = new Map(objects.map((o) => [o.id, o] as const));
  const targetLayerId = selectTargetFrameLayer(s)?.id;
  /** Frame-layer ancestors of `obj`, nearest first (cycle-guarded parent climb). */
  const frameOwners = (obj: SceneObject): string[] => {
    const out: string[] = [];
    const seen = new Set<string>([obj.id]);
    for (let p = obj.parentId ? byId.get(obj.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
      seen.add(p.id);
      if (p.isGroup && p.frames) out.push(p.id);
    }
    return out;
  };
  const frameLayerVM = (obj: SceneObject): TimelineFrameLayerVM | undefined => {
    if (!obj.isGroup || !obj.frames) return undefined;
    const filled = new Set(objects.filter((o) => o.parentId === obj.id && o.frameKeyId).map((o) => o.frameKeyId!));
    const labels = new Map(obj.frames.keys.map((k) => [k.id, k.label] as const));
    const tweened = new Set(obj.frames.keys.filter((k) => k.tween).map((k) => k.id));
    return {
      keys: frameKeySpans(obj.frames).map((sp) => ({
        id: sp.id,
        time: sp.start,
        end: sp.end,
        blank: !filled.has(sp.id),
        ...(labels.get(sp.id) ? { label: labels.get(sp.id) } : {}),
        current: spanContains(sp, time),
        ...(tweened.has(sp.id) ? { tween: true as const } : {}),
      })),
      end: obj.frames.end,
      targeted: obj.id === targetLayerId,
    };
  };

  const flatRows: TimelineRowVM[] = objects.map((obj) => {
    // Effective lock: own OR an ancestor group is locked (cascade). The row's dimming still
    // reflects the object's OWN lock (it mirrors the Layers lock toggle).
    const locked = isLockedInTree(obj, lockById);

    const scalarTracks: TimelineScalarTrackVM[] = (
      Object.entries(obj.tracks) as [AnimatableProperty, Keyframe[]][]
    ).map(([property, track]) => ({
      property,
      keyframes: (track ?? []).map((kf) => ({
        time: kf.time,
        selected:
          selectedKeyframe?.objectId === obj.id &&
          selectedKeyframe.property === property &&
          selectedKeyframe.time === kf.time,
      })),
    }));

    const shapeKeyframes: TimelineKeyframeVM[] = (obj.shapeTrack ?? []).map((kf) => ({
      time: kf.time,
      selected: selectedShapeKeyframe?.objectId === obj.id && selectedShapeKeyframe.time === kf.time,
    }));

    const colorTracks: TimelineColorTrackVM[] = (['fill', 'stroke'] as const).map((property) => ({
      property,
      keyframes: (obj.colorTracks?.[property] ?? []).map((kf) => ({
        time: kf.time,
        selected:
          selectedColorKeyframe?.objectId === obj.id &&
          selectedColorKeyframe.property === property &&
          selectedColorKeyframe.time === kf.time,
      })),
    }));

    const gradientTracks: TimelineColorTrackVM[] = (['fill', 'stroke'] as const).map((property) => ({
      property,
      keyframes: (obj.gradientTracks?.[property] ?? []).map((kf) => ({
        time: kf.time,
        selected:
          selectedGradientKeyframe?.objectId === obj.id &&
          selectedGradientKeyframe.property === property &&
          selectedGradientKeyframe.time === kf.time,
      })),
    }));

    const dashKeyframes: TimelineKeyframeVM[] = (obj.dashOffsetTrack ?? []).map((kf) => ({
      time: kf.time,
      selected: selectedDashKeyframe?.objectId === obj.id && selectedDashKeyframe.time === kf.time,
    }));

    const trimTracks: TimelineTrimTrackVM[] = (['start', 'end', 'offset'] as const)
      .map((prop) => ({
        prop,
        keyframes: (obj.trim?.[TRIM_TRACK_KEYS[prop]] ?? []).map((kf) => ({
          time: kf.time,
          selected:
            selectedTrimKeyframe?.objectId === obj.id &&
            selectedTrimKeyframe.prop === prop &&
            selectedTrimKeyframe.time === kf.time,
        })),
      }))
      .filter((t) => t.keyframes.length > 0);

    const progressKeyframes: TimelineKeyframeVM[] = (obj.motionPath?.progress ?? []).map((kf) => ({
      time: kf.time,
      selected: selectedProgressKeyframe?.objectId === obj.id && selectedProgressKeyframe.time === kf.time,
    }));

    const remapKeyframes: TimelineKeyframeVM[] = (obj.symbolTimeTrack ?? []).map((kf) => ({
      time: kf.time,
      selected: selectedRemapKeyframe?.objectId === obj.id && selectedRemapKeyframe.time === kf.time,
    }));

    const filterTracks: TimelineFilterTrackVM[] = [];
    const kindCount = new Map<string, number>();
    for (const f of obj.filters ?? []) {
      const n = (kindCount.get(f.kind) ?? 0) + 1;
      kindCount.set(f.kind, n);
      for (const param of Object.keys(FILTER_PARAMS[f.kind] ?? {})) {
        const key = filterTrackKey(f.id, param);
        const track = obj.filterTracks?.[key];
        if (!track || track.length === 0) continue;
        filterTracks.push({
          key,
          label: `${f.kind}${n > 1 ? ` #${n}` : ''} ${param}`,
          keyframes: track.map((kf) => ({
            time: kf.time,
            selected:
              selectedFilterKeyframe?.objectId === obj.id &&
              selectedFilterKeyframe.key === key &&
              selectedFilterKeyframe.time === kf.time,
          })),
        });
      }
    }

    return {
      id: obj.id,
      name: obj.name,
      ownLocked: !!obj.locked,
      locked,
      selected: obj.id === selectedObjectId,
      scalarTracks,
      shapeKeyframes,
      colorTracks,
      gradientTracks,
      dashKeyframes,
      trimTracks,
      progressKeyframes,
      remapKeyframes,
      filterTracks,
      ...(obj.isGroup && obj.frames ? { frameLayer: frameLayerVM(obj) } : {}),
      frameOwnerIds: frameOwners(obj),
      exposed: isExposedAt(obj, byId, time) !== false,
      inKeySelection: false,
      modifiers: modifierSummary(obj),
    };
  });

  // Multi-keyframe selection: every key of a selected row inside the range reads as selected.
  const keySel = s.keySelection;
  if (keySel) {
    const ids = new Set(keySel.objectIds);
    const mark = (kfs: TimelineKeyframeVM[]) => {
      for (const kf of kfs) if (kf.time >= keySel.start - 1e-6 && kf.time <= keySel.end + 1e-6) kf.selected = true;
    };
    for (const r of flatRows) {
      if (!ids.has(r.id)) continue;
      r.inKeySelection = true;
      for (const t of [...r.scalarTracks, ...r.colorTracks, ...r.gradientTracks, ...r.trimTracks, ...r.filterTracks]) mark(t.keyframes);
      for (const kfs of [r.shapeKeyframes, r.dashKeyframes, r.progressKeyframes, r.remapKeyframes]) mark(kfs);
    }
  }

  // A frame layer's descendants list right under its row (they may sit anywhere in objects[]);
  // every other row keeps its objects[] order — scenes without frame layers are unchanged.
  const childrenOf = new Map<string, TimelineRowVM[]>();
  for (const r of flatRows) {
    const owner = r.frameOwnerIds[0];
    if (owner) childrenOf.set(owner, [...(childrenOf.get(owner) ?? []), r]);
  }
  const rows: TimelineRowVM[] = [];
  const emitted = new Set<string>();
  const emit = (r: TimelineRowVM) => {
    if (emitted.has(r.id)) return;
    emitted.add(r.id);
    rows.push(r);
    for (const c of childrenOf.get(r.id) ?? []) emit(c);
  };
  for (const r of flatRows) if (r.frameOwnerIds.length === 0) emit(r);
  for (const r of flatRows) emit(r); // defensive: anything not reached above (cycles)

  const clipVM = (clip: AudioClip): TimelineAudioClipVM => ({
    id: clip.id,
    assetId: clip.assetId,
    startTime: clip.startTime,
    duration: clip.outPoint - clip.inPoint,
    inPoint: clip.inPoint,
    outPoint: clip.outPoint,
    fadeIn: clip.fadeIn ?? 0,
    fadeOut: clip.fadeOut ?? 0,
    sync: clip.sync ?? 'stream',
    plays: clip.loop ? 0 : clipPlays(clip),
    selected: clip.id === s.selectedAudioClipId,
  });
  const audioClipVMs: TimelineAudioClipVM[] = audioClips.map(clipVM);

  const tracks = s.history.present.audioTracks ?? [];
  const trackIds = new Set(tracks.map((t) => t.id));
  const untracked = audioClips.filter((c) => !c.trackId || !trackIds.has(c.trackId));
  const selectedAudioTrackId = s.selectedAudioTrackId;
  const audioTrackVMs: TimelineAudioTrackVM[] = [
    ...(untracked.length || tracks.length === 0
      ? [{ id: null, name: 'Audio', gain: 1, muted: false, solo: false, pan: 0, clips: untracked.map(clipVM), selected: false }]
      : []),
    ...tracks.map((t) => ({
      id: t.id,
      name: t.name,
      gain: t.gain,
      muted: t.muted,
      solo: t.solo,
      pan: t.pan ?? 0,
      clips: audioClips.filter((c) => c.trackId === t.id).map(clipVM),
      selected: t.id === selectedAudioTrackId,
    })),
  ];

  return {
    time,
    fps,
    duration: selectEditDuration(s),
    rows,
    camera: cameraRowVM(s),
    markers: selectActiveAssetId(s) == null ? sceneMarkers(s.history.present, selectActiveSceneId(s)) : [],
    audioClips: audioClipVMs,
    audioTracks: audioTrackVMs,
    autoKey: s.autoKey,
    onionSkin: s.onionSkin,
    multiFrame: s.multiFrame,
    playRange: s.playRange,
    frameThumbnails: s.frameThumbnails,
    snapEnabled: s.snapEnabled,
    gridEnabled: s.gridEnabled,
    gridSize: s.gridSize,
    timelineZoom: s.timelineZoom,
    frameEnabled: s.frameEnabled,
    graphEditorOpen: s.graphEditorOpen,
    hasSelection: s.selectedObjectIds.length > 0,
    keySelection: keySel ? { start: keySel.start, end: keySel.end } : null,
  };
}

/** The minimal shape `timelineIntents` needs from the vanilla `@savig/editor-state` store —
 *  avoids importing zustand's `StoreApi` type just for this signature. `store` (the real
 *  vanilla StoreApi) satisfies this structurally. */
export interface TimelineStore {
  getState: () => EditorState;
}

export function timelineIntents(store: TimelineStore) {
  const s = () => store.getState();
  return {
    seek: (time: number) => s().seek(time),
    selectObject: (id: string | null) => s().selectObject(id),
    selectKeyframe: (ref: KeyframeRef | null) => s().selectKeyframe(ref),
    selectKeyRange: (sel: KeySelection | null) => s().selectKeyRange(sel),
    moveKeySelection: (dt: number) => s().moveKeySelection(dt),
    stretchKeySelection: (end: number) => s().stretchKeySelection(end),
    reverseKeySelection: () => s().reverseKeySelection(),
    moveScalarKeyframe: (ref: KeyframeRef, time: number, value: number) => s().moveScalarKeyframe(ref, time, value),
    setScalarSegmentEasing: (ref: KeyframeRef, easing: Easing) => s().setScalarSegmentEasing(ref, easing),
    insertScalarKeyframe: (ref: KeyframeRef) => s().insertScalarKeyframe(ref),
    applyMotionPreset: (presetId: string, opts?: { duration?: number }) => s().applyMotionPreset(presetId, opts),
    pushToast: (kind: 'info' | 'error', message: string) => s().pushToast(kind, message),
    saveMotionPreset: (name: string) => s().saveMotionPreset(name),
    renameMotionPreset: (id: string, name: string) => s().renameMotionPreset(id, name),
    deleteMotionPreset: (id: string) => s().deleteMotionPreset(id),
    addPresetToLibrary: (id: string) => s().addPresetToLibrary(id),
    importPresetPack: (json: unknown) => s().importPresetPack(json),
    presetPack: (name?: string) => s().presetPack(name),
    selectShapeKeyframe: (ref: ShapeKeyframeRef | null) => s().selectShapeKeyframe(ref),
    selectColorKeyframe: (ref: ColorKeyframeRef | null) => s().selectColorKeyframe(ref),
    selectGradientKeyframe: (ref: GradientKeyframeRef | null) => s().selectGradientKeyframe(ref),
    selectDashKeyframe: (ref: DashKeyframeRef | null) => s().selectDashKeyframe(ref),
    selectTrimKeyframe: (ref: TrimKeyframeRef | null) => s().selectTrimKeyframe(ref),
    selectProgressKeyframe: (ref: ProgressKeyframeRef | null) => s().selectProgressKeyframe(ref),
    selectRemapKeyframe: (ref: RemapKeyframeRef | null) => s().selectRemapKeyframe(ref),
    selectFilterKeyframe: (ref: FilterKeyframeRef | null) => s().selectFilterKeyframe(ref),
    selectCameraKeyframe: (ref: CameraKeyframeRef | null) => s().selectCameraKeyframe(ref),
    selectCameraTool: () => s().setActiveTool('camera'),
    // Frame-by-frame strip (slice 3). The verbs act on the targeted layer at the playhead, so the
    // strip seeks and selects the layer first (see `targetFrameCell`).
    targetFrameCell: (layerId: string, time: number) => {
      const st = s();
      if (selectTargetFrameLayer(st)?.id !== layerId) st.selectObject(layerId);
      st.seek(time, { pastEnd: true }); // an empty cell past the end is a valid F5/F6/F7 target
    },
    moveFrameKeyTo: (keyId: string, time: number) => s().moveFrameKeyTo(keyId, time),
    setFrameKeyLabel: (keyId: string, label: string) => s().setFrameKeyLabel(keyId, label),
    insertFrames: () => s().insertFrames(1),
    removeFrames: () => s().removeFrames(1),
    insertFrameKeyframe: () => s().insertFrameKeyframe(),
    insertBlankFrameKeyframe: () => s().insertBlankFrameKeyframe(),
    clearFrameKeyframe: () => s().clearFrameKeyframe(),
    createShapeTween: () => s().createShapeTween(),
    removeShapeTween: () => s().removeShapeTween(),
    toggleAutoKey: () => s().toggleAutoKey(),
    toggleOnionSkin: () => s().toggleOnionSkin(),
    setEditMultipleFrames: (on: boolean) => s().setEditMultipleFrames(on),
    setMultiFrameRange: (first: number, last: number) => s().setMultiFrameRange(first, last),
    setPlayRange: (on: boolean) => s().setPlayRange(on),
    setPlayRangeFrames: (first: number, last: number) => s().setPlayRangeFrames(first, last),
    toggleFrameThumbnails: () => s().toggleFrameThumbnails(),
    selectFramesInRange: () => s().selectFramesInRange(),
    retimeSelectedKeyframe: (newTime: number) => s().retimeSelectedKeyframe(newTime),
    toggleSnap: () => s().toggleSnap(),
    toggleGrid: () => s().toggleGrid(),
    setGridSize: (n: number) => s().setGridSize(n),
    toggleFrame: () => s().toggleFrame(),
    toggleGraphEditor: () => s().toggleGraphEditor(),
    setTimelineZoom: (zoom: number) => s().setTimelineZoom(zoom),
    zoomTimelineIn: () => s().stepTimelineZoom(1),
    zoomTimelineOut: () => s().stepTimelineZoom(-1),
    addAudioTrack: () => s().addAudioTrack(),
    renameAudioTrack: (trackId: string, name: string) => s().renameAudioTrack(trackId, name),
    setAudioTrackProps: (
      trackId: string,
      props: { gain?: number; muted?: boolean; solo?: boolean; pan?: number; filter?: AudioFilter | null },
    ) => s().setAudioTrackProps(trackId, props),
    removeAudioTrack: (trackId: string) => s().removeAudioTrack(trackId),
    addAudioClip: (assetId: string) => s().addAudioClip(assetId),
    setAudioClipTiming: (clipId: string, timing: { startTime?: number; inPoint?: number; outPoint?: number }) =>
      s().setAudioClipTiming(clipId, timing),
    setAudioClipTrack: (clipId: string, trackId: string | null) => s().setAudioClipTrack(clipId, trackId),
    setAudioClipFades: (clipId: string, fades: { fadeIn?: number; fadeOut?: number }) =>
      s().setAudioClipFades(clipId, fades),
    removeAudioClip: (clipId: string) => s().removeAudioClip(clipId),
    selectAudioTrack: (trackId: string | null) => s().selectAudioTrack(trackId),
    selectAudioClip: (clipId: string | null) => s().selectAudioClip(clipId),
  };
}
