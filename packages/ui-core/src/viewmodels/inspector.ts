// Framework-neutral view-model + intents for the Inspector panel (slice 4, task 1 — pattern
// exemplar). `inspectorViewModel` is a PURE function `EditorState -> InspectorVM`: every
// derivation, formatted number, eligibility flag, dropdown/option list, sampled value, and
// keyframe/selection-kind resolution that used to live inline in `Inspector.tsx` lives here
// instead, so it would read identically if the component were rewritten in Svelte or Vue.
// `inspectorIntents` are thin wrappers around store actions — no logic beyond dispatch.
import {
  baseTextStyle,
  DEFAULT_LINE_HEIGHT,
  textAlignOf,
  textStyleAt,
  textFieldPlaceholders,
  WIDTH_PRESETS,
  sceneMarkers,
  buttonStatesOf,
  WIDTH_PRESET_IDS,
  frameKeySpans,
  spanContains,
  sampleObject,
  snapToFrame,
  sampleCamera,
  interpolate,
  suggestCorrespondence,
  shiftCorrespondence,
  reverseCorrespondence,
  symbolContains,
  isLockedInTree,
  projectScenes,
  TRIM_TRACK_KEYS,
  REPEAT_DEFAULTS,
  FILTER_DEFAULT_COLOR,
  FILTER_DEFAULT_SHADOW_COLOR,
  RAMP_FILTER_KINDS,
  filterRamp,
  FILTER_KINDS,
  FILTER_PARAMS,
  filterTrackKey,
  BLEND_MODES,
  defaultModifierAmplitude,
  TEXT_ANIMATOR_PRESETS,
  canWiggle,
  filterModifierKey,
  modifierTrack,
  parseFilterModifierKey,
  scale9Of,
} from '@savig/engine';
import type { TracedRegion,
  TextSpanStyle,
  ButtonState,
  WidthPreset,
  StrokeBrush,
  CameraAxis,
  CameraPose,
  AnimatableProperty,
  LoopMode,
  ModifierTarget,
  TextAnimator,
  PropertyModifier,
  Wiggle,
  BlendMode,
  Asset,
  AudioFilter,
  Behavior,
  BoolOp,
  BoneSpec,
  ColorProperty,
  Easing,
  FilterKind,
  Gradient,
  MorphMode,
  PathData,
  RenderState,
  RepeatSpec,
  RotationMode,
  SceneObject,
  SymbolAsset,
  SymbolTiming,
  TrimProperty,
  VectorAsset,
  VectorStyle,
  Scale9Grid,
  StrokeScaleMode,
} from '@savig/engine';
import { isSymbolInstance } from '@savig/interaction';
import type { AlignEdge, DistributeAxis } from '@savig/interaction';
import {
  selectSelectedObject,
  selectActiveSceneId,
  selectEditablePath,
  selectEditedShapeKeyframe,
  selectActiveObjects,
  selectActiveAssetId,
  selectActiveSymbolAsset,
  selectActiveSceneCamera,
  CAMERA_AXES,
  activeSceneDims,
  canRepeat,
} from '@savig/editor-state';
import type { EditorState, ToolMode } from '@savig/editor-state';
import { buildLockIndex } from './lockIndex';
import { canAlign, canDistribute, canBool, canCreateSymbol as canCreateSymbolPred, canOutlineStroke as canOutlineStrokePred, canShapeBuilder, canBlend, canCreateMask as canCreateMaskPred, canAttachToBone as canAttachToBonePred, canBindSkin as canBindSkinPred } from '../commands/predicates';
import { attachSelectedToBone, bindSelectedSkin, toggleShapeBuilder } from '../commands/intents';

const KF_EPS = 1e-6;

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// Describe the stored map relative to existing helpers (no new engine analyzer):
// 'auto' (absent) / 'suggested' (equals the suggestion) / 'custom' (anything else).
function correspondenceSummary(map: number[] | undefined, from: PathData, to: PathData): string {
  const n = from.nodes.length; // the map has one entry per FROM node
  if (!map) return `auto · ${n} nodes`;
  const suggested = suggestCorrespondence(from, to);
  const eq = map.length === suggested.length && map.every((v, i) => v === suggested[i]);
  return `${eq ? 'suggested' : 'custom'} · ${n} nodes`;
}

/** Option lists shared by the Behaviors/Interactions editors (M9): every project scene (for a
 *  `gotoScene` action or a `sceneStart`/`sceneEnd` behavior's `sceneId`) and every object in the
 *  active scope (for a `targetId` action arg) — same "id/name pair" shape as `swapTargets`/
 *  `pathTargets` above. */
export interface InspectorSceneOptionVM {
  id: string;
  name: string;
}

export interface InspectorEmptyVM {
  kind: 'empty';
  /** 'symbol' only when editing a symbol (root fallback otherwise) — drives the panel label. */
  scope: 'root' | 'symbol';
  /** The active artboard's current size (root meta, or the edited symbol's intrinsic size). */
  dims: { width: number; height: number };
  /** Project-level declared variables (M9) — absent `interactions.variables` reads as `[]`. */
  variables: Array<{ name: string; initial: number | string | boolean }>;
  /** Project-level global event handlers (M9) — absent `interactions.handlers` reads as `[]`. */
  handlers: Behavior[];
  /** Every scene in the project — for the InteractionsPanel's `gotoScene`/`sceneId` selects. */
  scenes: InspectorSceneOptionVM[];
  /** Every object in the active scope — for a global handler action's `targetId` select. */
  behaviorTargets: InspectorSceneOptionVM[];
  /** Camera panel (spec 2026-11-18-camera-tool); null inside a symbol (no camera there). */
  camera: InspectorCameraVM | null;
  /** Notes, tags and markers (roadmap 15 slice 7). */
  notes: InspectorDocNotesVM;
}

/** Notes and tags of one thing (object, scene or document); tags shown comma-separated. */
export interface InspectorNotesVM {
  notes: string;
  tags: string[];
}

/** The empty-selection notes panel: the document's notes, the active scene's (multi-scene only)
 *  and the active timeline's markers (null inside a symbol, where there are none). */
export interface InspectorDocNotesVM {
  document: InspectorNotesVM;
  scene: (InspectorNotesVM & { id: string; name: string }) | null;
  markers: Array<{ id: string; time: number; label: string }> | null;
}

/** The active view's camera at the playhead (spec 2026-11-18-camera-tool). */
export interface InspectorCameraVM {
  exists: boolean;
  /** The pose shown at the playhead (default framing when there is no camera). */
  pose: { x: number; y: number; zoom: number; rotation: number };
  /** Per axis: animated (has keys) and keyed at the playhead. */
  axes: Record<'x' | 'y' | 'zoom' | 'rotation', { animated: boolean; keyed: boolean }>;
  /** The camera key selected on the timeline, with the easing into it (preset name, or 'custom'). */
  selectedKey: { axis: CameraAxis; time: number; easing: string } | null;
  /** Per-axis shake (wiggle) and loop. */
  modifiers: Record<'x' | 'y' | 'zoom' | 'rotation', { wiggle: Wiggle | null; loop: LoopMode | null }>;
}

export function cameraVM(s: EditorState): InspectorCameraVM | null {
  if (selectActiveAssetId(s) !== null) return null;
  const cam = selectActiveSceneCamera(s);
  const { width, height, fps } = s.history.present.meta;
  const t = snapToFrame(s.time, fps);
  const pose = cam ? sampleCamera(cam, t) : { x: width / 2, y: height / 2, zoom: 1, rotation: 0 };
  const axes = {} as InspectorCameraVM['axes'];
  for (const a of CAMERA_AXES) {
    const track = cam?.tracks[a] ?? [];
    axes[a] = { animated: track.length > 0, keyed: track.some((k) => Math.abs(k.time - t) < 1e-6) };
  }
  const modifiers = {} as InspectorCameraVM['modifiers'];
  for (const a of CAMERA_AXES) modifiers[a] = { wiggle: cam?.modifiers?.[a]?.wiggle ?? null, loop: cam?.modifiers?.[a]?.loop ?? null };
  const ref = s.selectedCameraKeyframe;
  const kf = ref ? cam?.tracks[ref.axis]?.find((k) => Math.abs(k.time - ref.time) < 1e-6) : undefined;
  const selectedKey = ref && kf ? { axis: ref.axis, time: ref.time, easing: typeof kf.easing === 'string' ? kf.easing : 'custom' } : null;
  return { exists: !!cam, pose, axes, selectedKey, modifiers };
}

export interface InspectorMultiVM {
  kind: 'multi';
  count: number;
  someGrouped: boolean;
  canAlign: boolean;
  canDistribute: boolean;
  canBool: boolean;
  canCreateSymbol: boolean;
  /** Shape Builder entry eligibility (art-tools #7) — shares one definition with the command
   *  registry, like `canBool` above, so they never drift. The Inspector button ignores this while
   *  `shapeBuilderActive` is true (exit must always be available). */
  canShapeBuilder: boolean;
  /** Shape Builder mode is currently active (`s.shapeBuilder !== null`) — swaps the button's label
   *  to "Done" and keeps it enabled regardless of `canShapeBuilder`. */
  shapeBuilderActive: boolean;
  /** Blend eligibility (art-tools #9) — shares one definition with the command registry's
   *  `path.blend`, like `canBool`/`canShapeBuilder` above, so they never drift. Only meaningful
   *  (and only rendered by the Inspector) when `count === 2` — blend always takes exactly 2. */
  canBlend: boolean;
  /** Create Mask eligibility (mask layers) — shares the command registry's predicate. */
  canCreateMask: boolean;
  /** Attach to Bone eligibility (one bone + other objects selected). */
  canAttachToBone: boolean;
  canBindSkin: boolean;
}

/** Blend modes (spec 2026-11-15-blend-modes): the Inspector's dropdown, 'normal' first. */
export interface InspectorBlendOptionVM {
  value: 'normal' | BlendMode;
  label: string;
}

const blendLabel = (m: string): string => m.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

export const BLEND_MODE_OPTIONS: readonly InspectorBlendOptionVM[] = [
  { value: 'normal', label: 'Normal' },
  ...BLEND_MODES.map((m) => ({ value: m, label: blendLabel(m) })),
];

export interface InspectorGroupVM {
  kind: 'group';
  id: string;
  name: string;
  /** Layer opacity (roadmap 18) at the playhead: it fades the whole group, keyed like any property. */
  opacity: number;
  /** The group's blend mode ('normal' when absent): the subtree composites, then blends. */
  blendMode: 'normal' | BlendMode;
  /** Guides (spec 2026-11-15-bitmap-import): the group (and its subtree) is editor-only. */
  guide: boolean;
  mask: InspectorMaskVM | null;
  filters: InspectorFilterVM[];
  modifiers: InspectorModifiersVM;
  /** Present only on a frame-by-frame layer: the shape tween of the key under the playhead. */
  shapeTween: InspectorShapeTweenVM | null;
  /** Present only on a bone (spec 2026-11-13-bone-tool). */
  bone: InspectorBoneVM | null;
  /** Button symbols: the states this group shows in, when editing inside a button; else null. */
  buttonStates: ButtonState[] | null;
  /** Notes and tags (roadmap 15 slice 7). */
  notes: InspectorNotesVM;
}

/** Bone section: rest geometry, limits, pin and the pose at the playhead. */
export interface InspectorBoneVM {
  id: string;
  length: number;
  angle: number;
  min: number | null;
  max: number | null;
  pinned: boolean;
  /** Rotation (degrees) at the playhead — the pose. */
  rotation: number;
  /** Has rotation keyframes. */
  animated: boolean;
  /** Spring (spec 2026-11-14-bone-springs): strength 0 = off; damping 0–100. */
  springStrength: number;
  springDamping: number;
}

/** Damping a new spring starts with. */
export const DEFAULT_SPRING_DAMPING = 30;

function boneVM(obj: SceneObject, time: number): InspectorBoneVM | null {
  if (!obj.bone) return null;
  return {
    id: obj.id,
    length: obj.bone.length,
    angle: obj.bone.angle,
    min: obj.bone.min ?? null,
    max: obj.bone.max ?? null,
    pinned: !!obj.bone.pinned,
    rotation: sampleObject(obj, time).rotation,
    animated: (obj.tracks.rotation?.length ?? 0) > 0,
    springStrength: obj.bone.spring?.strength ?? 0,
    springDamping: obj.bone.spring?.damping ?? DEFAULT_SPRING_DAMPING,
  };
}

/** Shape tween row (spec 2026-11-13-shape-tween) for a selected frame layer. */
export interface InspectorShapeTweenVM {
  /** A key spans the playhead and has a following key (a tween can be created). */
  available: boolean;
  /** That key carries a tween. */
  active: boolean;
  /** The tween's easing preset name, or 'custom' for a bezier; 'linear' when absent. */
  easing: string;
  /** Shape hints on the tween (spec 2026-11-14-shape-hints). */
  hints: number;
}

function shapeTweenVM(obj: SceneObject, time: number): InspectorShapeTweenVM | null {
  if (!obj.frames) return null;
  const spans = frameKeySpans(obj.frames);
  const i = spans.findIndex((sp) => spanContains(sp, time));
  const tween = i >= 0 ? obj.frames.keys.find((k) => k.id === spans[i].id)?.tween : undefined;
  const e = tween?.easing ?? 'linear';
  return { available: i >= 0 && i < spans.length - 1, active: !!tween, easing: typeof e === 'string' ? e : 'custom', hints: tween?.hints?.length ?? 0 };
}

/** One numeric param of a filter card (filters spec 2026-11-13). */
export interface InspectorFilterParamVM {
  name: string;
  /** Value at the snapped playhead (track sampled when animated, else the static param). */
  value: number;
  min: number;
  max: number;
  step: number;
  /** The param has a keyframe track. */
  animated: boolean;
  /** A keyframe sits exactly at the snapped playhead. */
  keyedHere: boolean;
  /** Shown as a choice instead of a number (bevel `type`: index = value). */
  options?: string[];
  /** Shown as a checkbox (bevel `knockout`). */
  toggle?: boolean;
}

/** One card in the Inspector's Filters section, in stack order. */
export interface InspectorFilterVM {
  id: string;
  kind: FilterKind;
  label: string;
  enabled: boolean;
  params: InspectorFilterParamVM[];
  /** dropShadow / glow / bevel (highlight) only. */
  color: string | null;
  /** Bevel only. */
  shadowColor: string | null;
  /** Gradient glow / bevel only: the ramp stops. */
  ramp: { offset: number; color: string; opacity: number }[] | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

/** The kinds offered by the "Add filter" menu, with their labels. */
export const FILTER_KIND_LABELS: Record<FilterKind, string> = {
  blur: 'Blur',
  dropShadow: 'Drop shadow',
  glow: 'Glow',
  adjustColor: 'Adjust color',
  bevel: 'Bevel',
  gradientGlow: 'Gradient glow',
  gradientBevel: 'Gradient bevel',
  colorTransform: 'Color transform',
};
export const FILTER_KIND_OPTIONS: { kind: FilterKind; label: string }[] = FILTER_KINDS.map((kind) => ({ kind, label: FILTER_KIND_LABELS[kind] }));

const PARAM_STEP: Record<string, number> = { opacity: 0.05, strength: 0.1, knockout: 1, type: 1, brightness: 0.05, contrast: 0.05, saturation: 0.05, hue: 1, redMultiplier: 0.05, greenMultiplier: 0.05, blueMultiplier: 0.05, alphaMultiplier: 0.05, redOffset: 1, greenOffset: 1, blueOffset: 1, alphaOffset: 1 };

/** Property modifiers (specs 2026-11-16-property-modifiers, 2026-11-16-modifiers-everywhere): one
 *  card per modified channel. */
export interface InspectorModifierVM {
  property: ModifierTarget;
  label: string;
  wiggle: Wiggle | null;
  loop: LoopMode | null;
  /** A loop needs two keys at different times on this channel. */
  canLoop: boolean;
  /** False for colors, gradients and the shape morph (loop only). */
  canWiggle: boolean;
  /** Step for the wiggle amount field. */
  step: number;
}

/** A channel the "Add modifier" menu offers. */
export interface InspectorModifierOptionVM {
  property: ModifierTarget;
  label: string;
  /** Has two or more keys at different times, so a loop can repeat them. */
  canLoop: boolean;
  canWiggle: boolean;
  /** Already carries a wiggle / a loop. */
  hasWiggle: boolean;
  hasLoop: boolean;
}

export interface InspectorModifiersVM {
  items: InspectorModifierVM[];
  options: InspectorModifierOptionVM[];
}

const MODIFIER_LABELS: Partial<Record<ModifierTarget, string>> = {
  x: 'X', y: 'Y', scaleX: 'Scale X', scaleY: 'Scale Y', rotation: 'Rotation', opacity: 'Opacity', skewX: 'Skew X', skewY: 'Skew Y', rotationX: '3D Rotation X', rotationY: '3D Rotation Y',
  width: 'Width', height: 'Height', radiusX: 'Radius X', radiusY: 'Radius Y', cornerRadius: 'Corner radius',
  sides: 'Sides', starPoints: 'Star points', innerRatio: 'Inner radius', primitiveRotation: 'Shape rotation',
  textPathOffset: 'Text path offset', trimStart: 'Trim start', trimEnd: 'Trim end', trimOffset: 'Trim offset',
  motionProgress: 'Path progress', fill: 'Fill color', stroke: 'Stroke color', fillGradient: 'Fill gradient',
  strokeGradient: 'Stroke gradient', shape: 'Shape morph',
};


/** A readable label for any modifier target. `obj` names the filter for a filter param. */
export function modifierLabel(p: ModifierTarget | string, obj?: SceneObject): string {
  const f = parseFilterModifierKey(p);
  if (f) {
    const filters = obj?.filters ?? [];
    const filter = filters.find((x) => x.id === f.filterId);
    const kind = filter ? FILTER_KIND_LABELS[filter.kind] : 'Filter';
    const sameKind = filter ? filters.filter((x) => x.kind === filter.kind).length > 1 : false;
    const n = sameKind ? ` ${filters.filter((x) => x.kind === filter!.kind).indexOf(filter!) + 1}` : '';
    const param = f.param;
    return param === kind.toLowerCase() ? `${kind}${n}` : `${kind}${n} ${param}`;
  }
  return MODIFIER_LABELS[p as ModifierTarget] ?? p;
}

/** Default wiggle for a newly added one: a channel-sized amount, twice a second. */
export const defaultWiggle = (p: ModifierTarget): Wiggle => ({ amplitude: defaultModifierAmplitude(p), frequency: 2, seed: 0 });

function wiggleStep(p: ModifierTarget): number {
  const f = parseFilterModifierKey(p);
  if (f) return PARAM_STEP[f.param] ?? 1;
  if (p.startsWith('scale') || p === 'opacity') return 0.05;
  if (p.startsWith('trim') || p === 'motionProgress' || p === 'textPathOffset' || p === 'innerRatio') return 0.01;
  return 1;
}

function modifiersVM(obj: SceneObject, asset: Asset | undefined): InspectorModifiersVM {
  const vector = asset?.kind === 'vector' ? asset : undefined;
  const shapeType = vector?.shapeType;
  const geometry: ModifierTarget[] =
    shapeType === 'rect' ? ['width', 'height', 'cornerRadius'] : shapeType === 'ellipse' ? ['radiusX', 'radiusY'] : [];
  const prim = vector?.primitive;
  const primitive: ModifierTarget[] = prim
    ? [...(prim.kind === 'polygon' ? ['sides' as const] : ['starPoints' as const, 'innerRatio' as const]), 'primitiveRotation', 'cornerRadius']
    : [];
  const props: ModifierTarget[] = [
    'x', 'y', 'scaleX', 'scaleY', 'rotation', 'skewX', 'skewY', 'rotationX', 'rotationY', 'opacity', ...geometry, ...primitive,
    ...(obj.textPath ? ['textPathOffset' as const] : []),
    ...(obj.trim ? (['trimStart', 'trimEnd', 'trimOffset'] as const) : []),
    ...(obj.motionPath && obj.motionPath.progress.length > 0 ? ['motionProgress' as const] : []),
    ...(obj.filters ?? []).flatMap((f) => Object.keys(FILTER_PARAMS[f.kind] ?? {}).map((param) => filterModifierKey(f.id, param))),
    ...(obj.colorTracks?.fill?.length ? ['fill' as const] : []),
    ...(obj.colorTracks?.stroke?.length ? ['stroke' as const] : []),
    ...(obj.gradientTracks?.fill?.length ? ['fillGradient' as const] : []),
    ...(obj.gradientTracks?.stroke?.length ? ['strokeGradient' as const] : []),
    ...(obj.shapeTrack?.length ? ['shape' as const] : []),
  ];
  const unique = [...new Set(props)];
  const canLoop = (p: ModifierTarget) => {
    const t = modifierTrack(obj, p);
    return !!t && t.length >= 2 && t[t.length - 1].time > t[0].time;
  };
  const mods = obj.modifiers ?? {};
  // Modifiers on channels the menu doesn't list (e.g. set by an agent before the target went away)
  // still get a card so they can be removed.
  const modified = [...unique.filter((p) => mods[p]), ...(Object.keys(mods) as ModifierTarget[]).filter((p) => !unique.includes(p))];
  return {
    items: modified.map((p) => ({
      property: p, label: modifierLabel(p, obj), wiggle: mods[p]!.wiggle ?? null, loop: mods[p]!.loop ?? null,
      canLoop: canLoop(p), canWiggle: canWiggle(p), step: wiggleStep(p),
    })),
    options: unique.map((p) => ({ property: p, label: modifierLabel(p, obj), canLoop: canLoop(p), canWiggle: canWiggle(p), hasWiggle: !!mods[p]?.wiggle, hasLoop: !!mods[p]?.loop })),
  };
}

function filtersVM(obj: SceneObject, time: number): InspectorFilterVM[] {
  const list = obj.filters ?? [];
  return list.map((f, i) => {
    const specs = FILTER_PARAMS[f.kind] ?? {};
    const params = Object.entries(specs).map(([name, spec]) => {
      const track = obj.filterTracks?.[filterTrackKey(f.id, name)];
      const animated = !!track && track.length > 0;
      const raw = animated ? interpolate(track!, time) : f.params?.[name] ?? spec.def;
      return {
        name,
        value: round(Math.min(spec.max, Math.max(spec.min, raw))),
        min: spec.min,
        max: spec.max,
        step: PARAM_STEP[name] ?? 1,
        animated,
        keyedHere: animated && track!.some((k) => Math.abs(k.time - time) < KF_EPS),
        ...(name === 'type' ? { options: ['Inner', 'Outer', 'Full'] } : {}),
        ...(name === 'knockout' ? { toggle: true } : {}),
      };
    });
    const defColor = FILTER_DEFAULT_COLOR[f.kind];
    return {
      id: f.id,
      kind: f.kind,
      label: FILTER_KIND_LABELS[f.kind] ?? f.kind,
      enabled: f.enabled !== false,
      params,
      color: defColor !== undefined ? f.color ?? defColor : null,
      shadowColor: f.kind === 'bevel' ? f.shadowColor ?? FILTER_DEFAULT_SHADOW_COLOR : null,
      ramp: RAMP_FILTER_KINDS.includes(f.kind) ? filterRamp(f).map((st) => ({ offset: st.offset, color: st.color, opacity: st.opacity ?? 1 })) : null,
      canMoveUp: i > 0,
      canMoveDown: i < list.length - 1,
    };
  });
}

/** Mask layers (spec 2026-11-13): the selected object's mask role. Null for an ordinary object. */
export interface InspectorMaskVM {
  role: 'mask' | 'masked';
  /** role 'mask': how many objects in this scene it masks. */
  maskedCount: number;
  /** role 'masked': the mask's display name. */
  maskName?: string;
  /** role 'mask' (spec 2026-11-14-mask-modes): how it masks — by area or by brightness. */
  maskType?: 'alpha' | 'luminance';
  /** role 'mask': inverted (hides what it covers). */
  inverted?: boolean;
}

function maskVM(obj: SceneObject, objects: SceneObject[]): InspectorMaskVM | null {
  if (obj.isMask) {
    return {
      role: 'mask',
      maskedCount: objects.filter((o) => o.maskedBy === obj.id).length,
      maskType: obj.maskType === 'luminance' ? 'luminance' : 'alpha',
      inverted: obj.maskInvert === true,
    };
  }
  const m = obj.maskedBy ? objects.find((o) => o.id === obj.maskedBy) : undefined;
  return m?.isMask ? { role: 'masked', maskedCount: 0, maskName: m.name } : null;
}

export type InspectorKeyframeKind =
  | 'progress'
  | 'color'
  | 'gradient'
  | 'dash'
  | 'trim'
  | 'filter'
  | 'shape'
  | 'scalar';

export interface InspectorKeyframeCorrespondenceVM {
  from: PathData;
  to: PathData;
  map: number[] | undefined;
  summary: string;
  /** Shift controls only apply to a closed `to` path. */
  canShift: boolean;
}

export interface InspectorKeyframeVM {
  kind: InspectorKeyframeKind;
  header: string;
  easing: Easing;
  isRotation: boolean;
  rotationMode: RotationMode;
  inert: boolean;
  morph: MorphMode | null;
  correspondence: InspectorKeyframeCorrespondenceVM | null;
}

export interface InspectorNodeEasingVM {
  index: number;
  value: Easing;
  inert: boolean;
}

export interface InspectorMotionPathVM {
  orient: boolean;
  progressDisplay: number;
  progressAtSnapped: number;
}

/** Text-on-path binding panel (text-on-path #3). Only meaningful for a TEXT object —
 *  `InspectorSingleVM.textPath` is null for every other kind. `pathTargets` lists every
 *  eligible path in the active scope (swapTargets precedent: a plain vector `shapeType: 'path'`
 *  object, excluding live-boolean nodes — the same eligibility `bindTextPath`/`resolveTextPath`
 *  check) regardless of the current binding, so the bound target is always a valid `<select>`
 *  option. `offset` is track-sampled at the playhead when a non-empty `tracks.textPathOffset`
 *  exists, else the static `textPath.startOffset` base, else 0 while unbound. */
export interface InspectorTextPathVM {
  bound: boolean;
  pathTargets: { id: string; name: string }[];
  boundName: string | null;
  offset: number;
  /** True when `bound` but the bound `pathObjectId` no longer resolves in the active scope
   *  (target deleted/moved) — a dangling binding. Lets the Inspector render a placeholder
   *  "(missing target)" `<option>` so the controlled `<select>` value always matches an
   *  option (task-2 follow-up: the seam survey found the select's value could point at an
   *  id with no corresponding option, which React/DOM treats as no selection). */
  danglingTarget: boolean;
}

/** Text content/style panel (add-text tool, task 3). Only meaningful for a TEXT object —
 *  `InspectorSingleVM.text` is null for every other kind. Text asset fields are STATIC (no
 *  tracks/autoKey — text.startOffset-style keyframing doesn't apply here), so unlike most
 *  panels this is a direct read of the asset, not a sampled/track-aware value. `fontFamily`/
 *  `textAnchor` default to `''`/`'start'` when the asset field is absent, so the controlled
 *  `<input>`/`<select>` always has a defined value (never switches controlled->uncontrolled). */
export interface InspectorTextVM {
  content: string;
  fontSize: number;
  fill: string;
  fontFamily: string;
  textAnchor: 'start' | 'middle' | 'end';
  /** Rich text (roadmap 17): what the style controls act on — the characters selected while
   *  typing on the Stage, or the whole block. fontSize/fill/fontFamily above and the flags below
   *  are that target's style (the first selected character's). */
  scope: 'selection' | 'block';
  bold: boolean;
  italic: boolean;
  underline: boolean;
  letterSpacing: number;
  align: 'left' | 'center' | 'right' | 'justify';
  /** Wrap width, or null for auto width (no wrapping). */
  width: number | null;
  lineHeight: number;
  paragraphSpacing: number;
  /** The text is open for typing on the Stage. */
  editing: boolean;
  /** Dynamic / input field settings (roadmap 17), or null for static text. */
  field: { kind: 'dynamic' | 'input'; variable: string; maxChars: number | null; restrict: string; placeholders: string[] } | null;
}

/** Per-character text animation (spec 2026-11-16-text-animator), on a text object. */
export interface InspectorTextAnimationVM {
  /** The current animator, or null when the text isn't animated. */
  animator: TextAnimator | null;
  presets: { id: string; label: string }[];
}

export interface InspectorSymbolTintVM {
  enabled: boolean;
  color: string;
  amount: number;
}

export interface InspectorSymbolVM {
  remapOn: boolean;
  /** Only meaningful when `remapOn` is true. */
  internalTime: number;
  startOffset: number;
  /** Shared disabled gate for the constant timing fields (start offset/loop/pingPong/speed/
   *  playCount/phase) — true once a time-remap curve exists. */
  timingDisabled: boolean;
  loop: boolean;
  pingPong: boolean;
  speed: number;
  playCount: number;
  phase: number;
  duration: number;
  clip: boolean;
  /** 9-slice scaling (roadmap 13): the symbol's grid (insets), or null when off. */
  scale9: { left: number; top: number; right: number; bottom: number } | null;
  /** The content box size the grid insets are measured in. */
  symbolWidth: number;
  symbolHeight: number;
  /** Button symbols (spec 2026-11-19-button-symbols): the symbol switches Up/Over/Down states. */
  button: boolean;
  /** Button sounds (roadmap 19): the sound each state plays as an instance enters it ('' = none),
   *  and the library's sounds to pick from. */
  buttonSounds: { over: string; down: string; up: string };
  sounds: { id: string; name: string }[];
  swapTargets: { id: string; name: string }[];
  freezeFirstFrame: boolean;
  tint: InspectorSymbolTintVM;
}

/** Repeater panel (art-tools #3): mirrors RepeatSpec plus an `on` flag. `on: false` carries the
 *  defaults `{count:2, dx:0, dy:0, rotate:0, scale:1, stagger:0}` (obj.repeat absent — eligible
 *  but off); `on: true` carries the live spec. The VM field itself is null when the selected
 *  object fails `canRepeat` (a group container or a symbol instance). */
export interface InspectorRepeatVM {
  on: boolean;
  count: number;
  dx: number;
  dy: number;
  rotate: number;
  scale: number;
  stagger: number;
}

export interface InspectorSingleVM {
  kind: 'single';
  obj: SceneObject;
  sampled: RenderState;
  asset: Asset | undefined;
  /** Other library bitmaps a bitmap object can swap to (roadmap 17 Swap Bitmap); [] otherwise. */
  bitmapSwapTargets: { id: string; name: string }[];
  vector: VectorAsset | null;
  isInstance: boolean;
  /** Create Symbol is enabled unless the object is locked (own lock or an ancestor group). */
  canCreateSymbol: boolean;
  transform: Record<'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'skewX' | 'skewY' | 'rotationX' | 'rotationY' | 'opacity', number>;
  anchor: { x: number; y: number };
  /** Rounded geometry values keyed by every rect/ellipse geometry property; the component
   *  picks which keys apply based on `vector.shapeType`. */
  geometry: Record<string, number>;
  pathNodeCount: number;
  canRemoveShapeKeyframe: boolean;
  /** Outline stroke (M6) is enabled — mirrors the `path.outlineStroke` command's `when` gate
   *  (shares one definition with the command registry, like `canBool`, so they never drift). */
  canOutlineStroke: boolean;
  primitive: { sides: number; points: number; innerRatio: number; cornerRadius: number; rotation: number } | null;
  strokeWidth: number;
  dashOffset: number;
  /** A stroke dasharray is set — with `trimActive`, drives the dash/trim mutual-exclusion gate
   *  (dash wins at render; the UI disables the other family's controls). */
  dashed: boolean;
  /** Trim values at the playhead (sampled ?? base ?? identity {0,1,0}). */
  trimStart: number;
  trimEnd: number;
  trimOffset: number;
  /** The object has a trim path (`obj.trim` present). */
  trimActive: boolean;
  motionPath: InspectorMotionPathVM | null;
  /** Non-null only for a TEXT object (`asset.kind === 'text'`) — see InspectorTextVM. Content/
   *  style panel; precedes `textPath` (Text-on-Path binding) in the Inspector, same gate. */
  text: InspectorTextVM | null;
  /** Non-null only for a TEXT object (`asset.kind === 'text'`) — see InspectorTextPathVM. */
  textPath: InspectorTextPathVM | null;
  /** Non-null only for a TEXT object. */
  textAnimation: InspectorTextAnimationVM | null;
  keyframe: InspectorKeyframeVM | null;
  nodeEasing: InspectorNodeEasingVM | null;
  symbol: InspectorSymbolVM | null;
  /** Null when the selected object fails `canRepeat` (group container / symbol instance). */
  repeat: InspectorRepeatVM | null;
  /** Show the node-edit button row (Corner/Smooth, Join, Break, Delete node) — the node tool is
   *  active with a node selected. Folds the component's raw activeTool/selectedNodeIndex reads. */
  showNodeEditButtons: boolean;
  /** Auto-key on: property edits keyframe at the playhead. Gates the number-field `disabled`s. */
  autoKey: boolean;
  /** Distort / Envelope toggle state for a vector drawing (null for anything else). */
  warp: { mode: 'distort' | 'envelope' | 'pins' | null; pins: number } | null;
  /** Variable-width stroke (spec 2026-11-18-variable-width): which preset the selected drawing's
   *  width profile matches ('custom' when edited with the Width tool), or null for non-drawings. */
  widthPreset: WidthPreset | 'custom' | null;
  /** Art / pattern brush (roadmap 20) for a drawing: its brush (null = plain stroke) and the
   *  library symbols it can draw with. Null for non-drawings. */
  strokeBrush: { brush: StrokeBrush | null; choices: { id: string; name: string }[] } | null;
  /** This object's behaviors (M9) — absent `obj.behaviors` reads as `[]`. */
  behaviors: Behavior[];
  /** Every scene in the project — for a `gotoScene` action's `sceneId` select. */
  scenes: InspectorSceneOptionVM[];
  /** Every object in the active scope — for an action's `targetId` select. */
  behaviorTargets: InspectorSceneOptionVM[];
  /** Name of the bone this object is attached to (its direct parent), else null. */
  boneOwner: string | null;
  /** Bone skinning: the names of the bones bending this drawing, or null when it isn't skinned. */
  skinBones: string[] | null;
  /** Painted weights (roadmap 18): the skin's bones (id + name) and the weight brush, when on. */
  skinBoneList: { id: string; name: string }[] | null;
  weightPaint: { boneId: string; radius: number; strength: number; mode: 'add' | 'remove' | 'smooth' } | null;
  mask: InspectorMaskVM | null;
  filters: InspectorFilterVM[];
  modifiers: InspectorModifiersVM;
  /** Button symbols (spec 2026-11-19-button-symbols): the states this object shows in (its own or
   *  inherited from a group), when editing inside a button symbol; else null. */
  buttonStates: ButtonState[] | null;
}

export type InspectorVM = InspectorEmptyVM | InspectorMultiVM | InspectorGroupVM | InspectorSingleVM;

export interface StagePreset {
  label: string;
  width: number;
  height: number;
}

/** Common artboard sizes offered in the Inspector's stage-size panel (neutral data). */
export const STAGE_PRESETS: StagePreset[] = [
  { label: '720p', width: 1280, height: 720 },
  { label: '1080p', width: 1920, height: 1080 },
  { label: 'Square', width: 1080, height: 1080 },
  { label: 'Portrait', width: 1080, height: 1920 },
];

/** Button symbols: the states `obj` shows in while editing inside a button symbol, else null. */
function buttonStatesVM(s: EditorState, obj: SceneObject, objects: SceneObject[]): ButtonState[] | null {
  if (!selectActiveSymbolAsset(s)?.button) return null;
  return [...buttonStatesOf(obj, new Map(objects.map((o) => [o.id, o] as const)))];
}

/** Notes and tags as the panel shows them (roadmap 15 slice 7). */
export function notesOf(o: { notes?: string; tags?: string[] }): InspectorNotesVM {
  return { notes: o.notes ?? '', tags: o.tags ?? [] };
}

function docNotesVM(s: EditorState, scope: 'root' | 'symbol'): InspectorDocNotesVM {
  const project = s.history.present;
  const sceneId = selectActiveSceneId(s);
  const scene = project.scenes?.find((sc) => sc.id === sceneId);
  return {
    document: notesOf(project),
    scene: scene && scope === 'root' ? { id: scene.id, name: scene.name, ...notesOf(scene) } : null,
    markers: scope === 'root' ? sceneMarkers(project, sceneId).map((m) => ({ ...m })) : null,
  };
}

export function inspectorViewModel(s: EditorState): InspectorVM {
  const selectedIds = s.selectedObjectIds;
  const objects = selectActiveObjects(s);
  const assets = s.history.present.assets;
  const time = s.time;
  const fps = s.history.present.meta.fps;

  // --- multi-select -----------------------------------------------------------------------
  if (selectedIds.length > 1) {
    const someGrouped = selectedIds.some((id) => objects.find((o) => o.id === id)?.isGroup);
    // Availability gates (align/distribute movable count, boolean eligibility, create-symbol) share
    // one definition with the command registry (commands/predicates) so they never drift.
    return {
      kind: 'multi',
      count: selectedIds.length,
      someGrouped,
      canAlign: canAlign(s),
      canDistribute: canDistribute(s),
      canBool: canBool(s),
      canCreateSymbol: canCreateSymbolPred(s),
      canShapeBuilder: canShapeBuilder(s),
      shapeBuilderActive: !!s.shapeBuilder,
      canBlend: canBlend(s),
      canCreateMask: canCreateMaskPred(s),
      canAttachToBone: canAttachToBonePred(s),
      canBindSkin: canBindSkinPred(s),
    };
  }

  // Shared by both the empty (InteractionsPanel) and single (BehaviorsSection) branches below —
  // every project scene + every object in the active scope, for the behavior action editors'
  // `sceneId`/`targetId` selects (M9).
  const scenesVM: InspectorSceneOptionVM[] = projectScenes(s.history.present).map((sc) => ({
    id: sc.id,
    name: sc.name,
  }));
  const behaviorTargets: InspectorSceneOptionVM[] = objects.map((o) => ({ id: o.id, name: o.name }));

  const obj = selectSelectedObject(s);
  if (!obj) {
    // Shares selectActiveSymbolAsset with activeSceneDims (below), so scope and dims can never
    // disagree about whether the active artboard is a symbol.
    const scope: 'root' | 'symbol' = selectActiveSymbolAsset(s) ? 'symbol' : 'root';
    const model = s.history.present.interactions;
    return {
      kind: 'empty',
      scope,
      dims: activeSceneDims(s),
      variables: model?.variables ?? [],
      handlers: model?.handlers ?? [],
      scenes: scenesVM,
      behaviorTargets,
      camera: cameraVM(s),
      notes: docNotesVM(s, scope),
    };
  }

  // A group CONTAINER has no asset — a dedicated panel (never the asset-dependent editors
  // below, which would throw on a group). Slice 45b.
  if (obj.isGroup) {
    const t = snapToFrame(time, fps);
    return { kind: 'group', id: obj.id, name: obj.name, opacity: round(sampleObject(obj, time).opacity), blendMode: obj.blendMode ?? 'normal', guide: obj.guide === true, mask: maskVM(obj, objects), filters: filtersVM(obj, t), modifiers: modifiersVM(obj, undefined), shapeTween: shapeTweenVM(obj, t), bone: boneVM(obj, t), buttonStates: buttonStatesVM(s, obj, objects), notes: notesOf(obj) };
  }

  const lockById = buildLockIndex(objects);
  const sampled = sampleObject(obj, time);
  const asset = assets.find((a) => a.id === obj.assetId);
  const vector = asset && asset.kind === 'vector' ? asset : null;
  const isInstance = isSymbolInstance(obj, assets);
  const canCreateSymbol = !isLockedInTree(obj, lockById);

  const snapped = snapToFrame(time, fps);

  // --- selected keyframe (scalar or shape) on THIS object, for the easing editor. ----------
  let keyframe: InspectorKeyframeVM | null = null;
  const {
    selectedProgressKeyframe,
    selectedColorKeyframe,
    selectedGradientKeyframe,
    selectedDashKeyframe,
    selectedTrimKeyframe,
    selectedShapeKeyframe,
    selectedKeyframe,
    selectedFilterKeyframe,
  } = s;
  if (selectedProgressKeyframe && selectedProgressKeyframe.objectId === obj.id && obj.motionPath) {
    const track = obj.motionPath.progress;
    const idx = track.findIndex((k) => Math.abs(k.time - selectedProgressKeyframe.time) < KF_EPS);
    if (idx >= 0) {
      keyframe = {
        kind: 'progress',
        easing: track[idx].easing,
        header: `progress @ ${round(track[idx].time)}s`,
        isRotation: false,
        rotationMode: 'shortest',
        inert: idx === track.length - 1,
        morph: null,
        correspondence: null,
      };
    }
  } else if (selectedColorKeyframe && selectedColorKeyframe.objectId === obj.id) {
    const track = obj.colorTracks?.[selectedColorKeyframe.property];
    const idx = track ? track.findIndex((k) => Math.abs(k.time - selectedColorKeyframe.time) < KF_EPS) : -1;
    if (track && idx >= 0) {
      keyframe = {
        kind: 'color',
        easing: track[idx].easing,
        header: `${selectedColorKeyframe.property} @ ${round(track[idx].time)}s`,
        isRotation: false,
        rotationMode: 'shortest',
        inert: idx === track.length - 1,
        morph: null,
        correspondence: null,
      };
    }
  } else if (selectedGradientKeyframe && selectedGradientKeyframe.objectId === obj.id) {
    const track = obj.gradientTracks?.[selectedGradientKeyframe.property];
    const idx = track ? track.findIndex((k) => Math.abs(k.time - selectedGradientKeyframe.time) < KF_EPS) : -1;
    if (track && idx >= 0) {
      keyframe = {
        kind: 'gradient',
        easing: track[idx].easing,
        header: `${selectedGradientKeyframe.property} gradient @ ${round(track[idx].time)}s`,
        isRotation: false,
        rotationMode: 'shortest',
        inert: idx === track.length - 1,
        morph: null,
        correspondence: null,
      };
    }
  } else if (selectedDashKeyframe && selectedDashKeyframe.objectId === obj.id) {
    const track = obj.dashOffsetTrack;
    const idx = track ? track.findIndex((k) => Math.abs(k.time - selectedDashKeyframe.time) < KF_EPS) : -1;
    if (track && idx >= 0) {
      keyframe = {
        kind: 'dash',
        easing: track[idx].easing,
        header: `dash @ ${round(track[idx].time)}s`,
        isRotation: false,
        rotationMode: 'shortest',
        inert: idx === track.length - 1,
        morph: null,
        correspondence: null,
      };
    }
  } else if (selectedTrimKeyframe && selectedTrimKeyframe.objectId === obj.id) {
    const track = obj.trim?.[TRIM_TRACK_KEYS[selectedTrimKeyframe.prop]];
    const idx = track ? track.findIndex((k) => Math.abs(k.time - selectedTrimKeyframe.time) < KF_EPS) : -1;
    if (track && idx >= 0) {
      keyframe = {
        kind: 'trim',
        easing: track[idx].easing,
        header: `trim ${selectedTrimKeyframe.prop} @ ${round(track[idx].time)}s`,
        isRotation: false,
        rotationMode: 'shortest',
        inert: idx === track.length - 1,
        morph: null,
        correspondence: null,
      };
    }
  } else if (selectedFilterKeyframe && selectedFilterKeyframe.objectId === obj.id) {
    const track = obj.filterTracks?.[selectedFilterKeyframe.key];
    const idx = track ? track.findIndex((k) => Math.abs(k.time - selectedFilterKeyframe.time) < KF_EPS) : -1;
    if (track && idx >= 0) {
      const [fid, param] = [selectedFilterKeyframe.key.slice(0, selectedFilterKeyframe.key.lastIndexOf('.')), selectedFilterKeyframe.key.slice(selectedFilterKeyframe.key.lastIndexOf('.') + 1)];
      const f = obj.filters?.find((x) => x.id === fid);
      keyframe = {
        kind: 'filter',
        easing: track[idx].easing,
        header: `${f ? FILTER_KIND_LABELS[f.kind].toLowerCase() : 'filter'} ${param} @ ${round(track[idx].time)}s`,
        isRotation: false,
        rotationMode: 'shortest',
        inert: idx === track.length - 1,
        morph: null,
        correspondence: null,
      };
    }
  } else if (selectedShapeKeyframe && selectedShapeKeyframe.objectId === obj.id && obj.shapeTrack) {
    const track = obj.shapeTrack;
    const idx = track.findIndex((k) => Math.abs(k.time - selectedShapeKeyframe.time) < KF_EPS);
    if (idx >= 0) {
      const morph = track[idx].morph ?? 'corresponded';
      // Correspondence applies only to a corresponded transition INTO a next keyframe.
      let correspondence: InspectorKeyframeCorrespondenceVM | null = null;
      if (idx < track.length - 1 && morph === 'corresponded') {
        const from = track[idx].path;
        const to = track[idx + 1].path;
        const map = track[idx].correspondence;
        correspondence = { from, to, map, summary: correspondenceSummary(map, from, to), canShift: to.closed };
      }
      keyframe = {
        kind: 'shape',
        easing: track[idx].easing,
        header: `shape @ ${round(track[idx].time)}s`,
        isRotation: false,
        rotationMode: 'shortest',
        inert: idx === track.length - 1,
        morph,
        correspondence,
      };
    }
  } else if (selectedKeyframe && selectedKeyframe.objectId === obj.id) {
    const track = obj.tracks[selectedKeyframe.property];
    const idx = track ? track.findIndex((k) => Math.abs(k.time - selectedKeyframe.time) < KF_EPS) : -1;
    if (track && idx >= 0) {
      keyframe = {
        kind: 'scalar',
        easing: track[idx].easing,
        header: `${selectedKeyframe.property} @ ${round(track[idx].time)}s`,
        isRotation: selectedKeyframe.property === 'rotation',
        rotationMode: track[idx].rotationMode ?? 'shortest',
        inert: idx === track.length - 1,
        morph: null,
        correspondence: null,
      };
    }
  }

  // Per-node easing for the node selected on the keyframe at the playhead (corresponded only).
  let nodeEasing: InspectorNodeEasingVM | null = null;
  {
    const edited = selectEditedShapeKeyframe(s);
    if (
      s.selectedNodeRing === 0 && // per-node easings are a primary-path morph construct
      s.selectedNodeIndex != null &&
      edited &&
      s.selectedNodeIndex < edited.kf.path.nodes.length &&
      (edited.kf.morph ?? 'corresponded') === 'corresponded'
    ) {
      nodeEasing = {
        index: s.selectedNodeIndex,
        value: edited.kf.nodeEasings?.[s.selectedNodeIndex] ?? edited.kf.easing,
        inert: !!obj.shapeTrack && edited.index === obj.shapeTrack.length - 1,
      };
    }
  }

  // For a path: the shape actually shown/edited at the playhead (the sampled morph shape when
  // a shapeTrack exists, else the static base) — used for the node count.
  const editablePath = vector?.shapeType === 'path' ? selectEditablePath(s) : null;
  const pathNodeCount = editablePath?.nodes.length ?? vector?.path?.nodes.length ?? 0;

  // "Remove shape keyframe" is only meaningful when removeShapeKeyframe() would act: a
  // keyframe sits at the snapped playhead, or one is selected for this object.
  const canRemoveShapeKeyframe =
    (obj.shapeTrack?.length ?? 0) > 0 &&
    ((obj.shapeTrack?.some((k) => Math.abs(k.time - snapped) < KF_EPS) ?? false) ||
      selectedShapeKeyframe?.objectId === obj.id);

  // Shares one definition with the command registry (commands/predicates), like canBool above.
  const canOutlineStroke = canOutlineStrokePred(s);

  const transform = {
    x: round(sampled.x),
    y: round(sampled.y),
    scaleX: round(sampled.scaleX),
    scaleY: round(sampled.scaleY),
    rotation: round(sampled.rotation),
    skewX: round(sampled.skewX ?? 0),
    skewY: round(sampled.skewY ?? 0),
    rotationX: round(sampled.rotationX ?? 0),
    rotationY: round(sampled.rotationY ?? 0),
    opacity: round(sampled.opacity),
  };
  const anchor = { x: round(obj.anchorX), y: round(obj.anchorY) };
  const geometry: Record<string, number> = {
    width: round(sampled.geometry?.width ?? 0),
    height: round(sampled.geometry?.height ?? 0),
    cornerRadius: round(sampled.geometry?.cornerRadius ?? 0),
    radiusX: round(sampled.geometry?.radiusX ?? 0),
    radiusY: round(sampled.geometry?.radiusY ?? 0),
  };

  // Rotation is animatable (Task 3: obj.tracks.primitiveRotation, degrees) but primitive props
  // aren't in the ANIMATABLE/GEOMETRY loops `sampled` is built from, so it isn't on `sampled` —
  // read the track directly at the playhead (mirrors dashOffset's track-vs-static split above),
  // falling back to the static spec (radians -> degrees) when no track exists.
  const primitiveRotationTrack = obj.tracks.primitiveRotation;
  // Task 4b: sides/points(starPoints)/innerRatio/cornerRadius are animatable too, same as
  // rotation above, but also aren't in the ANIMATABLE/GEOMETRY loops `sampled` is built from —
  // same track-wins-at-playhead read, no unit conversion (track and spec share units).
  const primitiveParamAtPlayhead = (trackKey: AnimatableProperty, staticValue: number): number => {
    const track = obj.tracks[trackKey];
    return track && track.length > 0 ? interpolate(track, time) : staticValue;
  };
  const primitive = vector?.primitive
    ? {
        sides: primitiveParamAtPlayhead('sides', vector.primitive.sides ?? 5),
        points: primitiveParamAtPlayhead('starPoints', vector.primitive.points ?? 5),
        innerRatio: round(primitiveParamAtPlayhead('innerRatio', vector.primitive.innerRatio ?? 0.5)),
        cornerRadius: round(primitiveParamAtPlayhead('cornerRadius', vector.primitive.cornerRadius)),
        rotation: round(
          primitiveRotationTrack && primitiveRotationTrack.length > 0
            ? interpolate(primitiveRotationTrack, time)
            : (vector.primitive.rotation * 180) / Math.PI,
        ),
      }
    : null;

  const strokeWidth = vector ? round(vector.style.strokeWidth) : 0;
  const dashOffset = vector ? round(sampled.strokeDashoffset ?? vector.style.strokeDashoffset ?? 0) : 0;
  const dashed = !!vector && !!vector.style.strokeDasharray && vector.style.strokeDasharray.length > 0;
  // Trim at the playhead: the sampled RenderState (present iff obj.trim is), falling back to
  // the base values, else the identity window {0,1,0}.
  const trimSampled = vector ? sampled.trim ?? obj.trim : undefined;
  const trimStart = round(trimSampled?.start ?? 0);
  const trimEnd = round(trimSampled?.end ?? 1);
  const trimOffset = round(trimSampled?.offset ?? 0);
  const trimActive = !!obj.trim;

  const motionPath = obj.motionPath
    ? {
        orient: obj.motionPath.orient,
        progressDisplay: round(obj.motionPath.progress.length ? interpolate(obj.motionPath.progress, time) : 0),
        progressAtSnapped: round(
          obj.motionPath.progress.length ? interpolate(obj.motionPath.progress, snapped) : 0,
        ),
      }
    : null;

  // Text content/style (add-text tool, task 3): only meaningful for a TEXT object. Static asset
  // fields — no track/playhead sampling (see InspectorTextVM doc). fontFamily/textAnchor default
  // so the Inspector's controlled inputs always have a defined value.
  let text: InspectorTextVM | null = null;
  if (asset?.kind === 'text') {
    const te = s.textEdit && s.textEdit.objectId === obj.id ? s.textEdit : null;
    const scope = te && te.end > te.start ? 'selection' : 'block';
    const st = scope === 'selection' ? textStyleAt(asset, te!.start) : baseTextStyle(asset);
    text = {
      content: asset.content,
      fontSize: st.fontSize,
      fill: st.fill,
      fontFamily: st.fontFamily ?? '',
      textAnchor: asset.textAnchor ?? 'start',
      scope,
      bold: st.bold,
      italic: st.italic,
      underline: st.underline,
      letterSpacing: st.letterSpacing,
      align: textAlignOf(asset),
      width: asset.width ?? null,
      lineHeight: asset.lineHeight ?? DEFAULT_LINE_HEIGHT,
      paragraphSpacing: asset.paragraphSpacing ?? 0,
      editing: te !== null,
      field: asset.field
        ? { kind: asset.field.kind, variable: asset.field.variable ?? '', maxChars: asset.field.maxChars ?? null, restrict: asset.field.restrict ?? '', placeholders: textFieldPlaceholders(asset.content) }
        : null,
    };
  }

  // Text-on-path (text-on-path #3): only meaningful for a TEXT object. pathTargets mirrors
  // bindTextPath's eligibility (plain vector path, no live-boolean) — swapTargets precedent,
  // but does NOT exclude the currently bound target (it must remain a valid <select> option).
  let textPath: InspectorTextPathVM | null = null;
  if (asset?.kind === 'text') {
    const pathTargets = objects
      .filter((o) => o.id !== obj.id && !o.boolean)
      .filter((o) => {
        const a = assets.find((x) => x.id === o.assetId);
        return a?.kind === 'vector' && a.shapeType === 'path';
      })
      .map((o) => ({ id: o.id, name: o.name }));
    const boundTarget = obj.textPath ? objects.find((o) => o.id === obj.textPath!.pathObjectId) : undefined;
    const offsetTrack = obj.tracks.textPathOffset;
    const offset = obj.textPath
      ? round(offsetTrack && offsetTrack.length > 0 ? interpolate(offsetTrack, time) : obj.textPath.startOffset)
      : 0;
    const danglingTarget = !!obj.textPath && boundTarget === undefined;
    textPath = { bound: !!obj.textPath, pathTargets, boundName: boundTarget?.name ?? null, offset, danglingTarget };
  }

  let symbol: InspectorSymbolVM | null = null;
  if (isInstance) {
    const remapOn = !!obj.symbolTimeTrack && obj.symbolTimeTrack.length > 0;
    const timingDisabled = !!obj.symbolTimeTrack?.length;
    const activeAssetId = selectActiveAssetId(s);
    const swapTargets = assets
      .filter(
        (a) =>
          a.kind === 'symbol' &&
          a.id !== obj.assetId &&
          !(activeAssetId && (a.id === activeAssetId || symbolContains(a.id, activeAssetId, assets))),
      )
      .map((a) => ({ id: a.id, name: a.name }));
    symbol = {
      remapOn,
      internalTime: remapOn ? round(Math.max(0, interpolate(obj.symbolTimeTrack!, snapped))) : 0,
      startOffset: round(obj.symbolTime?.startOffset ?? 0),
      timingDisabled,
      loop: obj.symbolTime?.loop ?? false,
      pingPong: obj.symbolTime?.pingPong ?? false,
      speed: round(obj.symbolTime?.speed ?? 1),
      playCount: round(obj.symbolTime?.playCount ?? 0),
      phase: round(obj.symbolTime?.phase ?? 0),
      duration: round((asset as SymbolAsset | undefined)?.duration ?? 0),
      clip: (asset as SymbolAsset | undefined)?.clip ?? false,
      scale9: (() => {
        const g = asset?.kind === 'symbol' ? scale9Of(asset) : undefined;
        return g ? { left: round(g.left), top: round(g.top), right: round(g.right), bottom: round(g.bottom) } : null;
      })(),
      symbolWidth: round((asset?.kind === 'symbol' ? scale9Of(asset)?.width : undefined) ?? (asset as SymbolAsset | undefined)?.width ?? 0),
      symbolHeight: round((asset?.kind === 'symbol' ? scale9Of(asset)?.height : undefined) ?? (asset as SymbolAsset | undefined)?.height ?? 0),
      button: (asset as SymbolAsset | undefined)?.button ?? false,
      buttonSounds: (() => {
        const b = (asset as SymbolAsset | undefined)?.buttonSounds ?? {};
        return { over: b.over ?? '', down: b.down ?? '', up: b.up ?? '' };
      })(),
      sounds: assets.filter((a) => a.kind === 'audio').map((a) => ({ id: a.id, name: a.name })),
      swapTargets,
      freezeFirstFrame: obj.freezeFirstFrame ?? false,
      tint: {
        enabled: !!obj.tint,
        color: obj.tint?.color ?? '#ff0000',
        amount: obj.tint?.amount ?? 0.5,
      },
    };
  }

  // Repeater (art-tools #3): null when ineligible (group/instance — canRepeat mirrors the
  // store's own gate so the panel and the intents never disagree about eligibility). Eligible
  // but off (obj.repeat absent) reports the defaults with on:false; a live spec reports on:true
  // with its own values.
  const repeat: InspectorRepeatVM | null = canRepeat(obj, assets)
    ? { on: !!obj.repeat, ...(obj.repeat ?? REPEAT_DEFAULTS) }
    : null;

  return {
    kind: 'single',
    mask: maskVM(obj, objects),
    buttonStates: buttonStatesVM(s, obj, objects),
    boneOwner: (() => {
      const p = obj.parentId ? objects.find((o) => o.id === obj.parentId) : undefined;
      return p?.isGroup && p.bone ? p.name : null;
    })(),
    skinBones: obj.skin ? obj.skin.bones.map((id) => objects.find((o) => o.id === id)?.name ?? id) : null,
    skinBoneList: obj.skin ? obj.skin.bones.map((id) => ({ id, name: objects.find((o) => o.id === id)?.name ?? id })) : null,
    weightPaint: obj.skin ? s.weightPaint : null,
    filters: filtersVM(obj, snapped),
    modifiers: modifiersVM(obj, asset),
    obj,
    sampled,
    asset,
    bitmapSwapTargets: asset?.kind === 'image' ? assets.filter((a) => a.kind === 'image' && a.id !== asset.id).map((a) => ({ id: a.id, name: a.name })) : [],
    vector,
    isInstance,
    canCreateSymbol,
    transform,
    anchor,
    geometry,
    pathNodeCount,
    canRemoveShapeKeyframe,
    canOutlineStroke,
    primitive,
    strokeWidth,
    dashOffset,
    dashed,
    trimStart,
    trimEnd,
    trimOffset,
    trimActive,
    motionPath,
    text,
    textPath,
    textAnimation: asset?.kind === 'text'
      ? { animator: obj.textAnimator ?? null, presets: Object.entries(TEXT_ANIMATOR_PRESETS).map(([id, p]) => ({ id, label: p.label })) }
      : null,
    keyframe,
    nodeEasing,
    symbol,
    repeat,
    showNodeEditButtons: s.activeTool === 'node' && s.selectedNodeIndex != null,
    autoKey: s.autoKey,
    warp: vector ? { mode: s.warpMode, pins: obj?.pinWarp?.pins.length ?? 0 } : null,
    widthPreset: vector ? widthPresetOf(vector.style.widthProfile) : null,
    strokeBrush: vector
      ? {
          brush: vector.style.strokeBrush ?? null,
          choices: assets.filter((a) => a.kind === 'symbol' && !a.button).map((a) => ({ id: a.id, name: a.name })),
        }
      : null,
    behaviors: obj.behaviors ?? [],
    scenes: scenesVM,
    behaviorTargets,
  };
}

/** Infer a declared variable's runtime type from its authored initial-value TEXT (Interactions
 *  panel's "add variable" / initial-value fields): `"true"`/`"false"` (exact, case-sensitive) →
 *  boolean, a non-empty numeric string → number, else the raw string. Pure + exported so it can
 *  be pinned with a unit test independent of the React layer. */
export function inferVariableInitial(raw: string): number | string | boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  // Finite numbers only: 'Infinity'/'NaN' coerce via Number() but don't survive a JSON
  // round-trip (JSON.stringify → null → the sanitizer drops the variable) — keep them strings.
  if (raw.trim() !== '' && Number.isFinite(Number(raw))) return Number(raw);
  return raw;
}

/** The minimal shape `inspectorIntents` needs from the vanilla `@savig/editor-state` store —
 *  avoids importing zustand's `StoreApi` type just for this signature. `store` (the real
 *  vanilla StoreApi) satisfies this structurally. */
export interface InspectorStore {
  getState: () => EditorState;
}

function widthPresetOf(profile: readonly { t: number; w: number }[] | undefined): WidthPreset | 'custom' {
  if (!profile || profile.length === 0) return 'uniform';
  const key = JSON.stringify(profile);
  return WIDTH_PRESET_IDS.find((id) => JSON.stringify(WIDTH_PRESETS[id]) === key) ?? 'custom';
}

export function inspectorIntents(store: InspectorStore) {
  const s = () => store.getState();
  return {
    setProperty: (property: AnimatableProperty, value: number) => s().setProperty(property, value),
    addCamera: () => s().addCamera(),
    setCameraPose: (patch: Partial<CameraPose>) => s().setCameraPose(patch),
    removeCameraKeyframe: (axis: CameraAxis) => s().removeCameraKeyframe(axis),
    removeCamera: () => s().removeCamera(),
    setCameraKeyEasing: (easing: Easing) => s().setSelectedCameraKeyframeEasing(easing),
    setCameraModifier: (axis: CameraAxis, patch: Partial<PropertyModifier> | null) => s().setCameraModifier(axis, patch),
    setWarpMode: (mode: 'distort' | 'envelope' | 'pins' | null) => s().setWarpMode(mode),
    bakePerspective: () => s().bakePerspective(),
    traceBitmap: (objectId: string, regions: TracedRegion[]) => s().traceBitmap(objectId, regions),
    swapBitmap: (objectId: string, imageId: string) => s().swapBitmap(objectId, imageId),
    setBitmapSmoothing: (imageId: string, smoothing: boolean) => s().setBitmapSmoothing(imageId, smoothing),
    setStrokeBrush: (brush: StrokeBrush | null) => s().setStrokeBrush(brush),
    setWidthPreset: (preset: WidthPreset) => s().setWidthProfile(WIDTH_PRESETS[preset].map((st) => ({ ...st }))),
    setAnchor: (anchorX: number, anchorY: number) => s().setAnchor(anchorX, anchorY),
    duplicateSelected: () => s().duplicateSelected(),
    deleteSelectedObject: () => s().deleteSelectedObject(),
    groupSelected: () => s().groupSelected(),
    ungroupSelected: () => s().ungroupSelected(),
    createSymbol: () => s().createSymbol(),
    createButton: () => s().createSymbol({ button: true }),
    toggleGuide: () => s().toggleGuide(),
    setObjectNotes: (patch: { notes?: string | null; tags?: string[] | null }) => s().setObjectNotes(patch),
    setDocumentNotes: (patch: { notes?: string | null; tags?: string[] | null }) => s().setDocumentNotes(patch),
    setSceneNotes: (sceneId: string, patch: { notes?: string | null; tags?: string[] | null }) => s().setSceneNotes(sceneId, patch),
    addMarker: () => s().addMarker(),
    updateMarker: (id: string, patch: { time?: number; label?: string }) => s().updateMarker(id, patch),
    removeMarker: (id: string) => s().removeMarker(id),
    setBlendMode: (mode: 'normal' | BlendMode) => s().setBlendMode(mode === 'normal' ? null : mode),
    createMask: () => s().createMask(),
    releaseMask: () => s().releaseMask(),
    unmaskSelected: () => s().unmaskSelected(),
    setMaskStyle: (patch: { maskType?: 'alpha' | 'luminance'; maskInvert?: boolean }) => s().setMaskStyle(patch),
    addFilter: (kind: FilterKind) => s().addFilter(kind),
    setModifier: (property: ModifierTarget, patch: Partial<PropertyModifier> | null) => s().setPropertyModifier(property, patch),
    createShapeTween: (easing?: Easing) => s().createShapeTween(easing),
    removeShapeTween: () => s().removeShapeTween(),
    addShapeHint: () => s().addShapeHint(),
    removeShapeHints: () => s().removeShapeHints(),
    setBoneSpec: (boneId: string, partial: Partial<BoneSpec>) => s().setBoneSpec(boneId, partial),
    resetBonePose: (boneId: string) => s().resetBonePose(boneId),
    attachSelectedToBone: () => attachSelectedToBone(s()),
    detachSelectedFromBone: () => s().detachFromBone(s().selectedObjectIds),
    bindSelectedSkin: () => bindSelectedSkin(s()),
    unbindSkin: (id: string) => s().unbindSkin(id),
    setWeightPaint: (p: Parameters<EditorState['setWeightPaint']>[0]) => s().setWeightPaint(p),
    rebindSkin: (id: string) => {
      const o = selectActiveObjects(s()).find((x) => x.id === id);
      if (o?.skin) s().bindSkin(id, o.skin.bones);
    },
    removeFilter: (filterId: string) => s().removeFilter(filterId),
    moveFilter: (filterId: string, dir: -1 | 1) => s().moveFilter(filterId, dir),
    toggleFilter: (filterId: string) => s().toggleFilter(filterId),
    setFilterParam: (filterId: string, param: string, value: number) => s().setFilterParam(filterId, param, value),
    setFilterColor: (filterId: string, color: string) => s().setFilterColor(filterId, color),
    setFilterShadowColor: (filterId: string, color: string) => s().setFilterShadowColor(filterId, color),
    setFilterRamp: (filterId: string, ramp: { offset: number; color: string; opacity?: number }[]) => s().setFilterRamp(filterId, ramp),
    removeSelectedFilterKeyframe: () => s().removeSelectedFilterKeyframe(),
    setSymbolTiming: (partial: Partial<SymbolTiming>) => s().setSymbolTiming(partial),
    toggleSymbolTimeRemap: () => s().toggleSymbolTimeRemap(),
    setSymbolTimeRemap: (value: number) => s().setSymbolTimeRemap(value),
    setSymbolDuration: (symId: string, duration: number) => s().setSymbolDuration(symId, duration),
    setStageSize: (width: number, height: number) => s().setStageSize(width, height),
    setSymbolClip: (symId: string, clip: boolean) => s().setSymbolClip(symId, clip),
    setSymbolScale9: (symId: string, grid: Partial<Scale9Grid> | true | null) => s().setSymbolScale9(symId, grid),
    setSymbolButton: (symId: string, button: boolean) => s().setSymbolButton(symId, button),
    setButtonSound: (symId: string, state: ButtonState, assetId: string | null) => s().setButtonSound(symId, state, assetId),
    setButtonStates: (states: ButtonState[]) => s().setButtonStates(states),
    setInstanceFreeze: (freeze: boolean) => s().setInstanceFreeze(freeze),
    setInstanceTint: (tint: { color: string; amount: number } | undefined) => s().setInstanceTint(tint),
    swapSymbol: (instanceId: string, newSymId: string) => s().swapSymbol(instanceId, newSymId),
    setRepeat: (partial: Partial<RepeatSpec>) => s().setRepeat(partial),
    toggleRepeat: () => s().toggleRepeat(),
    booleanOp: (op: BoolOp, opts?: { live?: boolean }) => s().booleanOp(op, opts),
    outlineStroke: () => s().outlineStroke(),
    alignSelected: (edge: AlignEdge) => s().alignSelected(edge),
    distributeSelected: (axis: DistributeAxis) => s().distributeSelected(axis),
    distributeCentersSelected: (axis: DistributeAxis) => s().distributeCentersSelected(axis),
    distributeSpacingSelected: (axis: DistributeAxis, gap: number) => s().distributeSpacingSelected(axis, gap),
    centerOnCanvas: () => s().centerOnCanvas(),
    alignToCanvas: (edge: AlignEdge) => s().alignToCanvas(edge),
    reorderSelected: (op: Parameters<EditorState['reorderSelected']>[0]) => s().reorderSelected(op),
    setVectorStyle: (updates: Partial<VectorStyle>) => s().setVectorStyle(updates),
    /** Stroke scale mode (roadmap 19); 'normal' clears it. */
    setStrokeScale: (mode: 'normal' | StrokeScaleMode) => s().setVectorStyle({ strokeScale: mode === 'normal' ? undefined : mode }),
    setVectorColor: (property: ColorProperty, value: string) => s().setVectorColor(property, value),
    setVectorGradient: (property: ColorProperty, gradient: Gradient | undefined) =>
      s().setVectorGradient(property, gradient),
    setBitmapFill: (fill: Parameters<EditorState['setBitmapFill']>[0]) => s().setBitmapFill(fill),
    toggleSelectedNodeSmooth: () => s().toggleSelectedNodeSmooth(),
    joinSelectedNode: () => s().joinSelectedNode(),
    breakSelectedNode: () => s().breakSelectedNode(),
    deleteSelectedNode: () => s().deleteSelectedNode(),
    removeSelectedColorKeyframe: () => s().removeSelectedColorKeyframe(),
    removeSelectedGradientKeyframe: () => s().removeSelectedGradientKeyframe(),
    setStrokeDasharray: (dasharray: number[] | undefined) => s().setStrokeDasharray(dasharray),
    setStrokeDashoffset: (value: number) => s().setStrokeDashoffset(value),
    drawOn: () => s().drawOn(),
    removeSelectedDashKeyframe: () => s().removeSelectedDashKeyframe(),
    setTrim: (prop: TrimProperty, value: number) => s().setTrim(prop, value),
    removeSelectedTrimKeyframe: () => s().removeSelectedTrimKeyframe(),
    addShapeKeyframe: () => s().addShapeKeyframe(),
    removeShapeKeyframe: () => s().removeShapeKeyframe(),
    setSelectedKeyframeEasing: (easing: Easing) => s().setSelectedKeyframeEasing(easing),
    setSelectedKeyframeRotationMode: (mode: RotationMode) => s().setSelectedKeyframeRotationMode(mode),
    setSelectedShapeKeyframeMorph: (mode: MorphMode) => s().setSelectedShapeKeyframeMorph(mode),
    setSelectedShapeKeyframeCorrespondence: (c: number[] | undefined) =>
      s().setSelectedShapeKeyframeCorrespondence(c),
    setSelectedNodeEasing: (easing: Easing | undefined) => s().setSelectedNodeEasing(easing),
    removeMotionPath: (objectId: string) => s().removeMotionPath(objectId),
    setMotionPathOrient: (objectId: string, orient: boolean) => s().setMotionPathOrient(objectId, orient),
    setMotionProgress: (value: number) => s().setMotionProgress(value),
    setTextAssetFields: (patch: Parameters<EditorState['setTextAssetFields']>[0]) => s().setTextAssetFields(patch),
    setTextContent: (content: string) => s().setTextContent(content),
    applyTextStyle: (patch: TextSpanStyle) => s().applyTextStyle(patch),
    beginTextEdit: (objectId: string) => s().beginTextEdit(objectId),
    endTextEdit: () => s().endTextEdit(),
    bindTextPath: (pathObjectId: string) => s().bindTextPath(pathObjectId),
    unbindTextPath: () => s().unbindTextPath(),
    setTextAnimator: (patch: Partial<TextAnimator> | null, preset?: string) => s().setTextAnimator(patch, preset),
    setTextPathOffset: (value: number) => s().setTextPathOffset(value),
    setActiveTool: (tool: ToolMode) => s().setActiveTool(tool),
    setPrimitiveParam: (param: 'sides' | 'points' | 'innerRatio' | 'cornerRadius' | 'rotation', value: number) =>
      s().setPrimitiveParam(param, value),
    // The Shape Builder button's toggle — reuses the `path.shapeBuilder` command's own run logic
    // (commands/intents' `toggleShapeBuilder`) rather than re-deriving the enter/exit ternary.
    toggleShapeBuilder: () => toggleShapeBuilder(s()),
    blendSelected: (count: number, easing?: Easing) => s().blendSelected(count, easing),
    // Composes the two correspondence-edit-mode actions the "Edit links" button needs — the
    // overlay renders only in the node tool (it reuses the node-edit transform), so entering
    // edit mode must establish that precondition.
    toggleCorrespondenceEdit: () => {
      const st = store.getState();
      if (st.correspondenceEditing) {
        st.exitCorrespondenceEdit();
      } else {
        st.setActiveTool('node');
        st.enterCorrespondenceEdit();
      }
    },
    // Shape-keyframe correspondence helpers used by the Correspondence group's buttons.
    suggestCorrespondence: (from: PathData, to: PathData) =>
      s().setSelectedShapeKeyframeCorrespondence(suggestCorrespondence(from, to)),
    // Audio mixer lane props (task 5's Track section — `filter: null` clears the biquad filter).
    setAudioTrackProps: (
      trackId: string,
      props: { gain?: number; muted?: boolean; solo?: boolean; pan?: number; filter?: AudioFilter | null },
    ) => s().setAudioTrackProps(trackId, props),
    shiftCorrespondence: (cur: number[], n: number, delta: 1 | -1) =>
      s().setSelectedShapeKeyframeCorrespondence(shiftCorrespondence(cur, n, delta)),
    reverseCorrespondence: (cur: number[], n: number) =>
      s().setSelectedShapeKeyframeCorrespondence(reverseCorrespondence(cur, n)),
    // M9 interactivity — behaviors (`objectId: null` = a project-level global handler) + declared
    // variables. Thin wrappers, no logic beyond dispatch (BehaviorsSection/InteractionsPanel own
    // the editing/validation UX).
    addBehavior: (objectId: string | null, behavior: Omit<Behavior, 'id'>) => s().addBehavior(objectId, behavior),
    updateBehavior: (objectId: string | null, behaviorId: string, patch: Partial<Omit<Behavior, 'id'>>) =>
      s().updateBehavior(objectId, behaviorId, patch),
    removeBehavior: (objectId: string | null, behaviorId: string) => s().removeBehavior(objectId, behaviorId),
    addVariable: (name: string, initial: number | string | boolean) => s().addVariable(name, initial),
    updateVariable: (name: string, initial: number | string | boolean) => s().updateVariable(name, initial),
    removeVariable: (name: string) => s().removeVariable(name),
  };
}
