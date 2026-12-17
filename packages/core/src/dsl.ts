/** A declarative JSON "short" format + compiler. LLMs emit one structured document far more
 *  reliably than dozens of imperative edits; `compileShort` maps it to a `Project` via the
 *  headless builders (slice 1). `decompileProject` is the best-effort inverse for the
 *  DSL-authorable subset (rect/ellipse/path), so an agent can read a project back and re-edit it.
 *
 *  Groups (`type: 'group'`), library symbols (`doc.symbols`) and their instances
 *  (`type: 'instance'`) are covered since roadmap 15 slice 2; an instance's per-instance timing
 *  (time remap, loop mode, phase) is not.
 *
 *  Cross-object BINDINGS (motionPath, textPath) are also out of DSL scope — same reasoning as
 *  groups/symbols: `compileObjectsInto`/`decompileObjects` only know about a single object's own
 *  fields, and a binding names ANOTHER object by id, which the DSL has no vocabulary for. Each
 *  binding's per-property TRACK still round-trips, though, because it rides the generic
 *  `AnimatableProperty` track loop (no special-casing needed): `motionPath.progress` has no DSL
 *  equivalent at all (the whole `motionPath` field is skipped), but `textPathOffset` (an
 *  `AnimatableProperty`, see engine/types.ts) IS a plain track like `x`/`opacity`/etc., so
 *  `compileShort`/`decompileProject` carry it through `ShortObjectCommon.animate` untouched —
 *  even though `ShortText` has no field for `textPath.pathObjectId`/`startOffset`, so the
 *  BINDING itself must still be set with `bindTextPath`/a direct object patch after compiling.
 *  A `textPathOffset` track surviving on an unbound text object is inert (resolveTextPath
 *  requires `.textPath` to be present) but still counts toward `computeProjectDuration` via the
 *  generic `objectsMaxKeyframeTime` track scan — an orphaned track costs timeline length even
 *  though nothing visibly animates. */
import { bakeProjectSprings, createProject, isBone, normalizeMarkers, withNotes, removeShapeTween as removeTweenOp, FILTER_DEFAULT_COLOR, FILTER_DEFAULT_SHADOW_COLOR, FILTER_PARAMS, filterTrackKey, newId, TRIM_TRACK_KEYS } from '@savig/engine';
import type { SoundSync, TimeMarker, RotationMode, SymbolAsset, AnchorMode, AnimatableProperty, BlendMode, FilterKind, GradientStop, AudioClip, AudioFilter, Behavior, BehaviorAction, Camera, CameraAxis, CameraPose, DurationMode, Easing, FrameKey, ModifierTarget, PathData, Project, PropertyModifier, PropertyDriver, DataAsset, EasingName, RepeatSpec, Scene, SceneObject, ShapeHint, Transform2D, Transition, TrimProperty, Value, VectorStyle, TextAlign, TextAsset, TextField, TextStyleRange, HtmlPublishSettings, CubicBezierEasing, SavedEase, ObjectAccessibility } from '@savig/engine';
import { addAudioClip, addAudioTrack, addBehavior, addEllipse, addPath, addRect, addText, setAnchor, setBaseTransform, setKeyframe, setRepeat, setTrim, setTrimKeyframe, setVariable } from './build';
import { setCamera, setCameraKeyframe } from './camera';
import { addFrameLayer, putInFrameKey, shapeTween } from './frames';
import { addFilter, setFilterKeyframe } from './filters';
import { addBone, attachToBone, bindSkin } from './bones';
import { addImage, setGuide } from './images';
import { setBlendMode } from './blend';
import { setDepth } from './cameraDepth';
import { withSound } from './sound';
import { setCameraModifier, setModifier } from './modifiers';
import { addDataTable, bindAudioDriver, bindDataDriver } from './drivers';
import { setTextAnimation, type TextAnimationInput } from './textAnimator';
import { groupObjects, placeInstance } from './groups';
import { setDocumentNotes, setObjectNotes } from './notes';
import { setPublishSettings } from './publish';
import { resolveEasing, saveEase as saveEaseCore } from './timelineAgents';
import { cleanAccessibility, createSymbolAsset, setBitmapSmoothing } from '@savig/engine';
import { sceneContentAABB, withMeasuredBreaks } from '@savig/interaction';

export interface ShortKeyframe {
  /** Time in seconds. */
  t: number;
  value: number;
  /** linear | easeIn | easeOut | easeInOut, a cubic-bezier, a doc `eases` name, or a built-in
   *  preset name such as "backOut" or "Cubic In Out" (roadmap 18). */
  easing?: Easing | string;
  /** Rotation tracks only: 'raw' turns the literal way (0 -> 270 goes clockwise, 270°), instead of
   *  the default shortest way (-90°). Joints of a rig want 'raw'. */
  rotationMode?: RotationMode;
}

/** Per-property animation tracks (`x`, `y`, `scaleX`, `scaleY`, `rotation`, `opacity`, geometry…). */
export type ShortAnimate = Partial<Record<AnimatableProperty, ShortKeyframe[]>>;

/** Trim path (stroke draw-on window, 0..1 of path length): static base values plus optional
 *  per-property (`start`/`end`/`offset`) keyframe tracks. Mirrors `ShortCamera`'s base+animate shape. */
export interface ShortTrim {
  start?: number;
  end?: number;
  offset?: number;
  animate?: Partial<Record<TrimProperty, ShortKeyframe[]>>;
}

interface ShortObjectCommon {
  id?: string;
  name?: string;
  style?: Partial<VectorStyle>;
  /** Static transform overrides applied after creation (rotation/scale/opacity/…). */
  base?: Partial<Transform2D>;
  /** Rotation/scale pivot override. `mode` omitted keeps the builder default ('fraction' for
   *  vector shapes — x/y are then 0..1 of the shape bbox — 'absolute' for text). Lets a doc
   *  rotate a limb from its joint (`{ x: 0.5, y: 0 }` = top-centre) instead of the bbox centre. */
  anchor?: { x: number; y: number; mode?: AnchorMode };
  animate?: ShortAnimate;
  trim?: ShortTrim;
  /** Repeater (art-tools #3): N transformed, time-staggered copies of this leaf. Absent = single
   *  copy. Mirrors `SceneObject.repeat` exactly (static spec, no keyframe sub-shape). */
  repeat?: RepeatSpec;
  /** Pointer-event behaviors (M9 interactivity/scripting). Compiled via `addBehavior` right after
   *  the object is created, in array order. */
  behaviors?: ShortBehavior[];
  /** Mask layers (spec 2026-11-13): this object is a MASK — never drawn; its filled area reveals
   *  every object whose `maskedBy` names it. */
  mask?: boolean;
  /** Mask modes (spec 2026-11-14-mask-modes), with `mask: true`: 'luminance' = the mask's
   *  brightness reveals (white shows, black hides) instead of its area. */
  maskType?: 'luminance';
  /** With `mask: true`: inverted — the mask HIDES what it covers and shows everything else. */
  maskInvert?: boolean;
  /** Id of a `mask: true` object (anywhere in the same doc's object list) that masks this one. */
  maskedBy?: string;
  /** Guide (spec 2026-11-15-bitmap-import): shown in the editor, left out of every export. */
  guide?: boolean;
  /** Notes and tags (roadmap 15 slice 7): authoring metadata, never drawn or exported. */
  notes?: string;
  tags?: string[];
  /** Blend mode (spec 2026-11-15-blend-modes): how this object (a frame layer: all its drawings,
   *  as one) combines with what is beneath — 'multiply', 'screen', 'overlay', … Absent = normal. */
  blend?: BlendMode | 'normal';
  /** Accessibility for published HTML (roadmap 19): screen-reader name and description, keyboard
   *  order, or hidden for decoration. Top-level objects only. */
  a11y?: ObjectAccessibility;
  /** Camera depth (roadmap 16, spec 2026-12-14-camera-depth): px behind (+) or in front of (−) the
   *  camera's focal plane, so camera pans and zooms parallax it (1000 pans at half speed, −500 at
   *  double). A group's or frame layer's depth applies to everything in it. Ignored inside symbols. */
  depth?: number;
  /** Attach to camera: stays fixed on the artboard while the camera moves (HUD, caption). */
  attachToCamera?: boolean;
  /** Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design): the id of another
   *  object in the same list whose move, turn and scale this one follows without being grouped.
   *  This object's own x / y / rotation / scale are then in that object's space. Top-level objects
   *  only (a grouped object follows its group). */
  follows?: string;
  /** Property modifiers (spec 2026-11-16-property-modifiers): procedural motion per property with
   *  no hand-placed keys, e.g. `{ rotation: { wiggle: { amplitude: 10, frequency: 2 } }, x: { loop: 'pingpong' } }`.
   *  Loop repeats the property's keys after the last one (`cycle`) or back and forth (`pingpong`). */
  modifiers?: Partial<Record<ModifierTarget, PropertyModifier>>;
  /** Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers): per numeric property, a
   *  column of a doc `data` table or audio loudness, baked into that property's keys. E.g.
   *  `{ height: { data: "sales", column: "units", every: 1, scale: 2, easing: "easeInOut" } }`. */
  drivers?: Partial<Record<AnimatableProperty, ShortDriver>>;
  /** Filters & color effects (spec 2026-11-13-filters), applied in order. */
  filters?: ShortFilter[];
  /** Bone skinning (spec 2026-11-14): ids of the bones that bend this rect/ellipse/path (it
   *  becomes a path). Bound against the armature at REST, after the whole doc is built; needs an
   *  `id`. Written in rest-pose coordinates, like attached drawings. */
  skin?: string[];
}

/** Param names across all filter kinds (each kind accepts its own subset — see FILTER_PARAMS). */
export type ShortFilterParam = 'blur' | 'dx' | 'dy' | 'opacity' | 'strength' | 'brightness' | 'contrast' | 'saturation' | 'hue' | 'distance' | 'angle' | 'type' | 'knockout';

/** One filter, DSL-facing: kind + flat static params (omitted = default), optional static color,
 *  `enabled: false` to keep it but skip it, and per-param keyframe tracks in `animate`. E.g.
 *  `{ kind: 'glow', color: '#ffcc00', blur: 8, animate: { strength: [{ t: 0, value: 0 }, { t: 1, value: 2 }] } }`. */
export type ShortFilter = {
  kind: FilterKind;
  id?: string;
  /** dropShadow / glow color; bevel highlight. */
  color?: string;
  /** bevel only. */
  shadowColor?: string;
  /** gradientGlow / gradientBevel: 2..32 stops `{ offset 0..1, color, opacity? }`. */
  ramp?: GradientStop[];
  enabled?: boolean;
  animate?: Partial<Record<ShortFilterParam, ShortKeyframe[]>>;
} & Partial<Record<ShortFilterParam, number>>;

const SHORT_FILTER_RESERVED = new Set(['kind', 'id', 'color', 'shadowColor', 'ramp', 'enabled', 'animate']);

/** One event → actions binding, DSL-facing (mirrors `Behavior` 1:1 — see engine/types.ts). Lives
 *  either on a `ShortObjectCommon.behaviors` entry (pointer events only) or on
 *  `ShortDoc.interactions.handlers` (global events only). `id` is optional in (a fresh one is
 *  minted when absent) and always emitted on decompile. */
export interface ShortBehavior {
  id?: string;
  event: Behavior['event'];
  key?: string;
  sceneId?: string;
  actions: Array<{ kind: BehaviorAction['kind']; args?: Record<string, string>; if?: string }>;
}

/** Project-level interactivity (M9): declared variables + global handlers. Mirrors
 *  `InteractionModel` — compiled AFTER objects/scenes/audio, regardless of `doc.scenes`
 *  (project-wide, not scene-scoped — the audio precedent). */
export interface ShortInteractions {
  variables?: Array<{ name: string; initial: Value }>;
  handlers?: ShortBehavior[];
}

export interface ShortRect extends ShortObjectCommon {
  type: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ShortEllipse extends ShortObjectCommon {
  type: 'ellipse';
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ShortPath extends ShortObjectCommon {
  type: 'path';
  path: PathData;
}
export interface ShortText extends ShortObjectCommon {
  type: 'text';
  content: string;
  x: number;
  y: number;
  fontSize?: number;
  fontFamily?: string;
  textAnchor?: 'start' | 'middle' | 'end';
  /** Per-character animation (spec 2026-11-16-text-animator): a full animator, or `preset`
   *  (typewriter, fadeUp, dropIn, wordsUp, scatter, fadeOut) plus overrides. */
  textAnimation?: TextAnimationInput;
  // Rich text (roadmap 17): a newline in `content` starts a paragraph.
  /** Wrap width in px (absent = no wrapping). */
  width?: number;
  align?: TextAlign;
  /** Multiple of the line's largest font size (default 1.2). */
  lineHeight?: number;
  paragraphSpacing?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  letterSpacing?: number;
  /** Per-character styles over code points [start, end) of `content`. */
  styles?: TextStyleRange[];
  /** A dynamic (`{name}` placeholders) or input (viewer types into `variable`) field. */
  field?: TextField;
}
/** A bitmap image (spec 2026-11-15-bitmap-import): `src` is a base64 PNG/JPEG/GIF/WebP data URL;
 *  (x, y) is the top-left; width/height default to the natural size (one given keeps the aspect). */
export interface ShortImage extends ShortObjectCommon {
  type: 'image';
  src: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** false draws enlarged pixels sharp (pixel art, roadmap 17). Default true. */
  smoothing?: boolean;
}
/** A single drawable leaf — what a frame-by-frame key can hold. */
export type ShortShape = ShortRect | ShortEllipse | ShortPath | ShortText | ShortImage;

/** Shape tween on a frames key (spec 2026-11-13-shape-tween): the key's drawing morphs into the
 *  next key's drawing. `'shape'` = linear; `{ easing }` picks the easing; `hints` (spec
 *  2026-11-14-shape-hints) pin spots: `{ a: {x,y}, b: {x,y} }` in layer space — the start outline's
 *  point nearest `a` morphs to the end outline's point nearest `b`. */
export type ShortTween = 'shape' | { easing?: Easing; hints?: ShapeHint[] };

/** A frame-by-frame layer (spec 2026-11-07 §DSL): a run of keys, each showing its own drawing
 *  from its `time` until the next key (the last one until `end`). Key objects are in the layer's
 *  local space — the layer sits at (x, y), default 0,0 = artboard space. `end` defaults to one
 *  frame past the last key. Groups inside a key are out of DSL scope (as at the top level). */
export interface ShortFrames {
  type: 'frames';
  id?: string;
  name?: string;
  x?: number;
  y?: number;
  end?: number;
  keys: Array<{ time: number; label?: string; id?: string; objects: ShortShape[]; tween?: ShortTween }>;
  /** Mask layers: a frame layer can be a mask (an animated, hand-drawn mask) or be masked. */
  mask?: boolean;
  maskType?: 'luminance';
  maskInvert?: boolean;
  maskedBy?: string;
  /** Filters on the whole layer (applied to every drawing). */
  filters?: ShortFilter[];
  /** Camera depth / attach to camera for the whole layer (roadmap 16). */
  depth?: number;
  attachToCamera?: boolean;
  /** Layer parenting (roadmap 20): the whole layer follows this object's transform. */
  follows?: string;
  /** Notes and tags (roadmap 15 slice 7): authoring metadata, never drawn or exported. */
  notes?: string;
  tags?: string[];
}

/** Compile a doc object's `filters` onto the compiled object `id`. */
function applyFilterFields(project: Project, id: string, filters: ShortFilter[] | undefined): Project {
  if (filters === undefined) return project;
  if (!Array.isArray(filters)) throw new Error('compileShort: filters must be an array');
  for (const f of filters) {
    const params: Record<string, number> = {};
    for (const [k, v] of Object.entries(f)) if (!SHORT_FILTER_RESERVED.has(k)) params[k] = v as number;
    let filterId: string;
    ({ project, filterId } = addFilter(project, id, { kind: f.kind, id: f.id, params, color: f.color, shadowColor: f.shadowColor, ramp: f.ramp, enabled: f.enabled }));
    for (const [param, kfs] of Object.entries(f.animate ?? {})) {
      for (const kf of kfs ?? []) project = setFilterKeyframe(project, { objectId: id, filterId, param, time: kf.t, value: kf.value, easing: kf.easing as Easing | undefined });
    }
  }
  return project;
}

/** Decompile-side inverse of `applyFilterFields`: non-default params / color only, tracks as `animate`. */
function filterFieldsOf(o: SceneObject): { filters?: ShortFilter[] } {
  if (!o.filters?.length) return {};
  return {
    filters: o.filters.map((f) => {
      const out: Record<string, unknown> = { kind: f.kind, id: f.id };
      const specs = FILTER_PARAMS[f.kind] ?? {};
      for (const [name, spec] of Object.entries(specs)) {
        const v = f.params?.[name];
        if (v !== undefined && v !== spec.def) out[name] = v;
      }
      if (f.color !== undefined && f.color !== FILTER_DEFAULT_COLOR[f.kind]) out.color = f.color;
      if (f.shadowColor !== undefined && f.shadowColor !== FILTER_DEFAULT_SHADOW_COLOR) out.shadowColor = f.shadowColor;
      if (f.ramp !== undefined) out.ramp = f.ramp.map((st) => ({ ...st }));
      if (f.enabled === false) out.enabled = false;
      const animate: Record<string, ShortKeyframe[]> = {};
      for (const name of Object.keys(specs)) {
        const track = o.filterTracks?.[filterTrackKey(f.id, name)];
        if (track?.length) animate[name] = track.map((k) => ({ t: k.time, value: k.value, ...(k.easing !== 'linear' ? { easing: k.easing } : {}), ...(k.rotationMode === 'raw' ? { rotationMode: 'raw' as const } : {}) }));
      }
      if (Object.keys(animate).length) out.animate = animate;
      return out as ShortFilter;
    }),
  };
}

/** Set a compiled object's mask fields. Links are written as-is (a mask may come later in the
 *  doc); `validateProject` reports a link that doesn't resolve. */
function applyMaskFields(project: Project, id: string, o: MaskFields): Project {
  project = applyNotesFields(project, id, o);
  if (o.guide) project = setGuide(project, [id]);
  if (o.blend !== undefined && o.blend !== 'normal') project = setBlendMode(project, [id], o.blend);
  if (o.a11y) {
    const a11y = cleanAccessibility(o.a11y);
    if (a11y) project = { ...project, objects: project.objects.map((x) => (x.id === id ? { ...x, a11y } : x)) };
  }
  if (o.depth !== undefined || o.attachToCamera) {
    if (o.attachToCamera !== undefined && typeof o.attachToCamera !== 'boolean') throw new Error('compileShort: attachToCamera must be a boolean');
    project = setDepth(project, [id], { ...(o.depth !== undefined ? { depth: o.depth } : {}), ...(o.attachToCamera ? { attachToCamera: true } : {}) });
  }
  if (o.follows !== undefined) {
    if (typeof o.follows !== 'string' || !o.follows) throw new Error('compileShort: follows must be an object id');
    // Written as-is (the parent may come later in the doc); validateProject reports a bad link.
    project = { ...project, objects: project.objects.map((x) => (x.id === id ? { ...x, followId: o.follows } : x)) };
  }
  if (!o.mask && o.maskedBy === undefined) return project;
  if (o.maskType !== undefined && o.maskType !== 'luminance') throw new Error(`compileShort: maskType must be 'luminance' (got ${JSON.stringify(o.maskType)})`);
  const style = o.mask ? { ...(o.maskType === 'luminance' ? { maskType: 'luminance' as const } : {}), ...(o.maskInvert ? { maskInvert: true } : {}) } : {};
  return {
    ...project,
    objects: project.objects.map((x) =>
      x.id === id ? { ...x, ...(o.mask ? { isMask: true, ...style } : {}), ...(o.maskedBy !== undefined ? { maskedBy: o.maskedBy } : {}) } : x,
    ),
  };
}

/** Notes and tags (roadmap 15 slice 7) onto a compiled object. */
function applyNotesFields(project: Project, id: string, o: { notes?: string; tags?: string[] }): Project {
  if (o.notes === undefined && o.tags === undefined) return project;
  if (o.notes !== undefined && typeof o.notes !== 'string') throw new Error('compileShort: notes must be a string');
  if (o.tags !== undefined && (!Array.isArray(o.tags) || !o.tags.every((t) => typeof t === 'string'))) throw new Error('compileShort: tags must be an array of strings');
  return setObjectNotes(project, id, { notes: o.notes, tags: o.tags });
}

function notesFieldsOf(o: { notes?: string; tags?: string[] }): { notes?: string; tags?: string[] } {
  return { ...(o.notes ? { notes: o.notes } : {}), ...(o.tags?.length ? { tags: [...o.tags] } : {}) };
}

/** Mask fields, plus the guide flag and blend mode (they ride the same per-object apply/emit seam). */
type MaskFields = { a11y?: ObjectAccessibility; mask?: boolean; maskType?: 'luminance'; maskInvert?: boolean; maskedBy?: string; guide?: boolean; blend?: BlendMode | 'normal'; depth?: number; attachToCamera?: boolean; follows?: string; modifiers?: Partial<Record<ModifierTarget, PropertyModifier>>; drivers?: Partial<Record<AnimatableProperty, ShortDriver>>; notes?: string; tags?: string[] };

/** Set a compiled object's modifiers (after its filters, which filter-param modifiers name). */
function applyModifierFields(project: Project, id: string, modifiers: MaskFields['modifiers']): Project {
  for (const [prop, m] of Object.entries(modifiers ?? {})) {
    if (m) project = setModifier(project, id, prop as ModifierTarget, { wiggle: m.wiggle, loop: m.loop });
  }
  return project;
}

/** Bind a compiled object's drivers (after its own keys, which mode "add" adds to). */
function applyDriverFields(project: Project, id: string, drivers: MaskFields['drivers']): Project {
  for (const [prop, d] of Object.entries(drivers ?? {}) as [AnimatableProperty, ShortDriver | undefined][]) {
    if (!d) continue;
    const shaping = { scale: d.scale, offset: d.offset, smoothing: d.smoothing, mode: d.mode };
    if (d.audio) {
      if (!Array.isArray(d.audio.levels) || !(d.audio.fps > 0)) throw new Error('compileShort: a driver\'s audio needs levels and fps');
      project = bindAudioDriver(project, id, prop, { levels: d.audio.levels, levelsFps: d.audio.fps, start: d.audio.start, ...shaping });
    } else {
      if (typeof d.data !== 'string' || typeof d.column !== 'string') throw new Error(`compileShort: driver for "${prop}" needs data + column, or audio`);
      project = bindDataDriver(project, id, prop, { table: d.data, column: d.column, timeColumn: d.timeColumn, every: d.every, start: d.start, easing: d.easing, ...shaping });
    }
  }
  return project;
}

/** A baked driver back as DSL (its source; the keys come from `under` via unbakeDrivers). */
function shortDriverOf(d: PropertyDriver): ShortDriver {
  const src = d.source;
  const base: ShortDriver =
    src.kind === 'data'
      ? {
          data: src.assetId,
          column: src.column,
          ...(src.timeColumn !== undefined ? { timeColumn: src.timeColumn } : {}),
          ...(src.every !== undefined ? { every: src.every } : {}),
          ...(src.start ? { start: src.start } : {}),
          ...(src.easing ? { easing: src.easing } : {}),
        }
      : { audio: { start: src.start, fps: src.fps, levels: [...src.levels] } };
  return {
    ...base,
    ...(d.scale !== undefined ? { scale: d.scale } : {}),
    ...(d.offset !== undefined ? { offset: d.offset } : {}),
    ...(d.smoothing !== undefined ? { smoothing: d.smoothing } : {}),
    ...(d.mode === 'add' ? { mode: 'add' as const } : {}),
  };
}

/** Every driven track put back to the property's own keys, so decompile writes those as
 *  `animate` and the `drivers` re-bake on compile. */
function unbakeDrivers(project: Project): Project {
  const unbake = (objs: SceneObject[]) =>
    objs.map((o) => {
      if (!o.drivers) return o;
      const tracks = { ...o.tracks };
      for (const [prop, d] of Object.entries(o.drivers) as [AnimatableProperty, PropertyDriver | undefined][]) {
        if (!d) continue;
        if (d.under?.length) tracks[prop] = d.under;
        else delete tracks[prop];
      }
      return { ...o, tracks };
    });
  return {
    ...project,
    objects: unbake(project.objects),
    ...(project.scenes ? { scenes: project.scenes.map((sc) => ({ ...sc, objects: unbake(sc.objects) })) } : {}),
    assets: project.assets.map((a) => (a.kind === 'symbol' ? { ...a, objects: unbake(a.objects) } : a)),
  };
}

function compileDataInto(project: Project, data: ShortData[] | undefined): Project {
  if (data === undefined) return project;
  if (!Array.isArray(data)) throw new Error('compileShort: doc.data must be an array');
  for (const t of data) {
    if (!t || typeof t.id !== 'string') throw new Error('compileShort: each data table needs an id');
    ({ project } = addDataTable(project, { id: t.id, name: t.name ?? t.id, text: t.text, columns: t.columns, rows: t.rows }));
  }
  return project;
}

function decompileData(project: Project): ShortData[] | undefined {
  const tables = project.assets.filter((a): a is DataAsset => a.kind === 'data');
  return tables.length ? tables.map((t) => ({ id: t.id, name: t.name, columns: [...t.columns], rows: t.rows.map((r) => [...r]) })) : undefined;
}

/** Decompile-side inverse of `applyMaskFields`. */
function maskFieldsOf(o: SceneObject): MaskFields {
  return {
    ...(o.isMask ? { mask: true } : {}),
    ...(o.isMask && o.maskType === 'luminance' ? { maskType: 'luminance' as const } : {}),
    ...(o.isMask && o.maskInvert ? { maskInvert: true } : {}),
    ...(o.maskedBy !== undefined ? { maskedBy: o.maskedBy } : {}),
    ...(o.guide ? { guide: true } : {}),
    ...(o.blendMode ? { blend: o.blendMode } : {}),
    ...(o.a11y ? { a11y: structuredClone(o.a11y) } : {}),
    ...(typeof o.depth === 'number' ? { depth: o.depth } : {}),
    ...(o.attachToCamera ? { attachToCamera: true } : {}),
    ...(o.followId ? { follows: o.followId } : {}),
    ...(o.modifiers ? { modifiers: structuredClone(o.modifiers) } : {}),
    ...(o.drivers
      ? { drivers: Object.fromEntries(Object.entries(o.drivers).filter(([, d]) => d).map(([p, d]) => [p, shortDriverOf(d!)])) as MaskFields['drivers'] }
      : {}),
    ...notesFieldsOf(o),
  };
}

/** A bone (spec 2026-11-13-bone-tool §Agent parity): a nested armature tree. `x`/`y` is the joint
 *  in the parent bone's space — artboard space at rest — and a child bone without `x`/`y` starts at
 *  its parent's tip. `children` are child bones and the drawings attached to this bone, written in
 *  REST-pose coordinates (they follow the bone once it rotates). `animate.rotation` is the pose
 *  (degrees away from rest, keyed over time); `base.rotation` a static pose. */
export interface ShortBone {
  type: 'bone';
  id?: string;
  name?: string;
  x?: number;
  y?: number;
  length: number;
  angle?: number;
  min?: number;
  max?: number;
  pinned?: boolean;
  /** Spring follow-through (0–100 each; damping defaults to 30) — baked when the short compiles. */
  spring?: { strength: number; damping?: number };
  base?: Partial<Transform2D>;
  animate?: ShortAnimate;
  children?: Array<ShortBone | ShortShape>;
  /** Notes and tags (roadmap 15 slice 7): authoring metadata, never drawn or exported. */
  notes?: string;
  tags?: string[];
}

/** A group (roadmap 15 slice 2): `children` are written in the group's own space (artboard space
 *  while the group is untransformed). The pivot defaults to the children's bounding-box centre;
 *  `anchor` ({ x, y } absolute) overrides it. `base` / `animate` move the whole group. */
export interface ShortGroup extends ShortObjectCommon {
  type: 'group';
  children: ShortObject[];
}

/** An instance of a `doc.symbols` entry (roadmap 15 slice 2). With `x`/`y` the symbol content's
 *  centre lands there; otherwise `base.x`/`base.y` offset it from where the content was drawn.
 *  The pivot is the content's centre unless `anchor` ({ x, y } absolute) says otherwise. */
export interface ShortInstance extends ShortObjectCommon {
  type: 'instance';
  symbol: string;
  x?: number;
  y?: number;
}

/** A reusable library symbol: drawn once, placed many times with `type: 'instance'`. Editing it
 *  changes every instance. A symbol may hold instances of symbols listed BEFORE it. */
export interface ShortSymbol {
  id: string;
  name?: string;
  /** A button symbol (Up/Over/Down/Hit states; see set_button_states). */
  button?: boolean;
  /** Sounds on the symbol's own timeline (roadmap 19): every instance plays them on its clock. */
  sounds?: ShortAudioClip[];
  /** Button sounds (roadmap 19): an audio asset id per state, played as an instance enters it. */
  buttonSounds?: Partial<Record<'up' | 'over' | 'down', string>>;
  objects: ShortObject[];
}

export type ShortObject = ShortShape | ShortFrames | ShortBone | ShortGroup | ShortInstance;

export interface ShortCamera {
  base?: Partial<CameraPose>;
  animate?: Partial<Record<CameraAxis, ShortKeyframe[]>>;
  /** Camera modifiers (spec 2026-11-16-modifiers-everywhere): wiggle (shake) / loop per axis. */
  modifiers?: Partial<Record<CameraAxis, PropertyModifier>>;
}

export interface ShortScene {
  name?: string;
  duration: number;
  objects: ShortObject[];
  camera?: ShortCamera;
  transitionIn?: Transition;
  /** Notes, tags and named timeline markers (roadmap 15 slice 7). */
  notes?: string;
  tags?: string[];
  markers?: ShortMarker[];
}

/** A named moment on a timeline (roadmap 15 slice 7): `t` seconds on that scene's clock. */
export interface ShortMarker {
  t: number;
  label: string;
  id?: string;
}

/** One audio clip: `at`/`in`/`out` map onto `AudioClip.startTime`/`inPoint`/`outPoint` (the
 *  builder's own field names — see `addAudioClip`). Short, DSL-facing names since these appear
 *  once per clip, possibly many times per document. */
export interface ShortAudioClip {
  id?: string;
  asset: string;
  at: number;
  in: number;
  out: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** Sound sync (roadmap 19): 'event' plays whole, 'start' not over itself, 'stop' silences the
   *  same sound; absent = 'stream' (follows the playhead). */
  sync?: SoundSync;
  /** Plays back to back (>= 2). */
  repeat?: number;
  /** Repeat until the timeline ends. */
  loop?: true;
}

/** Multitrack audio (project-level — a single master-timeline mixer, not scene-scoped). A track's
 *  `clips` are nested (assigned that track's id); top-level `clips` play on the implicit default
 *  lane (no `trackId`). */
export interface ShortAudio {
  tracks?: Array<{ id?: string; name?: string; gain?: number; pan?: number; filter?: AudioFilter; clips?: ShortAudioClip[] }>;
  clips?: ShortAudioClip[];
}

/** A property driver (roadmap 16). Give `data` + `column` (rows every `every` seconds from
 *  `start`, default one per frame, or at `timeColumn`'s seconds; `easing` between rows), or `audio`
 *  loudness per frame (0..1 at `fps` from `start`). value = offset + scale × source; `smoothing`
 *  averages over that many seconds; mode "add" adds to the property's own `animate` keys. */
export interface ShortDriver {
  data?: string;
  column?: string;
  timeColumn?: string;
  every?: number;
  start?: number;
  easing?: EasingName;
  audio?: { start?: number; fps: number; levels: number[] };
  scale?: number;
  offset?: number;
  smoothing?: number;
  mode?: 'replace' | 'add';
}

/** A data table (roadmap 16): `columns` + `rows`, or CSV / TSV / JSON `text`. */
export interface ShortData {
  id: string;
  name?: string;
  columns?: string[];
  rows?: (number | string | null)[][];
  text?: string;
}

export interface ShortDoc {
  /** Data tables (roadmap 16) that object `drivers` read. */
  data?: ShortData[];
  meta?: { name?: string; width?: number; height?: number; fps?: number; loop?: boolean; duration?: number; durationMode?: DurationMode };
  /** Library symbols (roadmap 15 slice 2), compiled before any scene so instances can use them. */
  symbols?: ShortSymbol[];
  /** Single-scene object list. Mutually exclusive with `scenes`. */
  objects?: ShortObject[];
  /** Optional animatable camera (slice 8a): a view transform over the whole short. */
  camera?: ShortCamera;
  /** Multi-scene sequence. Mutually exclusive with `objects`. */
  scenes?: ShortScene[];
  /** Multitrack audio (project-level, regardless of `scenes`). */
  audio?: ShortAudio;
  /** M9 interactivity/scripting: declared variables + global handlers (project-level, regardless
   *  of `scenes`). */
  interactions?: ShortInteractions;
  /** Document notes and tags (roadmap 15 slice 7). */
  notes?: string;
  tags?: string[];
  /** Named timeline markers of a single-scene doc (with `scenes`, each scene has its own). */
  markers?: ShortMarker[];
  /** HTML publish settings (roadmap 17): how the exported page scales, starts and loads. */
  publish?: { html?: HtmlPublishSettings };
  /** Saved eases (roadmap 18): named curves stored in the document and usable by name in any
   *  key's `easing`. `easing` is a cubic-bezier or a built-in preset name. */
  eases?: Array<{ name: string; easing: CubicBezierEasing | string }>;
}

/** Saved eases first, then every keyframe `easing` given by a preset or saved name becomes its
 *  curve. Drivers keep their own four-name easing (they read data rows, not keys). */
function resolveDocEases(doc: ShortDoc): { doc: ShortDoc; eases: SavedEase[] } {
  const eases: SavedEase[] = [];
  let tmp = createProject();
  for (const e of doc.eases ?? []) {
    tmp = saveEaseCore(tmp, e.name, e.easing, { id: newId() });
  }
  eases.push(...(tmp.eases ?? []));
  const basic = new Set(['linear', 'easeIn', 'easeOut', 'easeInOut']);
  const walk = (v: unknown, key: string): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (!v || typeof v !== 'object') return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === 'drivers' || k === 'eases' || k === 'data' || k === 'textAnimator' || k === 'animator') out[k] = x;
      else if (k === 'easing' && typeof x === 'string' && !basic.has(x)) out[k] = resolveEasing(tmp, x);
      else out[k] = walk(x, k);
    }
    return out;
  };
  return { doc: walk(doc, '') as ShortDoc, eases };
}

// --- compile helpers ---

function compileFramesInto(project: Project, f: ShortFrames): Project {
  if (!Array.isArray(f.keys) || f.keys.length === 0) throw new Error('compileShort: a frames layer needs a non-empty keys array');
  const keys = f.keys.map((k) => ({ ...k, id: k.id ?? newId() }));
  let layerId: string;
  ({ project, id: layerId } = addFrameLayer(project, { id: f.id, name: f.name, x: f.x, y: f.y, end: f.end, keys }));
  for (const k of keys) {
    if (!Array.isArray(k.objects)) throw new Error('compileShort: each frames key needs an objects array');
    if (k.objects.some((o) => (o as { type?: string }).type === 'frames')) throw new Error('compileShort: frames layers cannot nest');
    const before = new Set(project.objects.map((o) => o.id));
    project = compileObjectsInto(project, k.objects);
    for (const o of project.objects) {
      if (!before.has(o.id) && !o.parentId) project = putInFrameKey(project, o.id, layerId, k.id);
    }
  }
  // Tweens bake once every key's drawing exists (each reads the NEXT key's drawing).
  for (const k of [...keys].reverse()) {
    if (k.tween === undefined) continue;
    if (k.tween !== 'shape' && (typeof k.tween !== 'object' || k.tween === null)) {
      throw new Error(`compileShort: a key's tween must be 'shape' or { easing } (got ${JSON.stringify(k.tween)})`);
    }
    project = shapeTween(project, layerId, k.id, k.tween === 'shape' ? {} : { easing: k.tween.easing, ...(k.tween.hints !== undefined ? { hints: k.tween.hints } : {}) });
  }
  return applyDriverFields(applyModifierFields(applyFilterFields(applyMaskFields(project, layerId, f), layerId, f.filters), layerId, (f as MaskFields).modifiers), layerId, (f as MaskFields).drivers);
}

/** Build `b`'s armature tree at rest: bones first, each child drawing compiled then attached (so
 *  its rest coordinates hold); the poses (`base` / `animate`) go on once every attach is done. */
function compileBoneInto(project: Project, b: ShortBone, parentId?: string): Project {
  const poses: Array<{ id: string; b: ShortBone }> = [];
  const build = (p: Project, bone: ShortBone, parent?: string): Project => {
    let id: string;
    ({ project: p, id } = addBone(p, { id: bone.id, name: bone.name, parentId: parent, x: bone.x, y: bone.y, length: bone.length, angle: bone.angle, min: bone.min, max: bone.max, pinned: bone.pinned, spring: bone.spring }));
    poses.push({ id, b: bone });
    for (const c of bone.children ?? []) {
      if (c.type === 'bone') {
        p = build(p, c, id);
        continue;
      }
      if ((c as { type?: string }).type === 'frames') throw new Error('compileShort: a frames layer cannot be attached to a bone');
      const before = new Set(p.objects.map((o) => o.id));
      p = compileObjectsInto(p, [c]);
      const added = p.objects.filter((o) => !before.has(o.id) && !o.parentId).map((o) => o.id);
      if (added.length) p = attachToBone(p, id, added);
    }
    return p;
  };
  project = build(project, b, parentId);
  for (const { id, b: bone } of poses) {
    project = applyNotesFields(project, id, bone);
    if (bone.base) project = setBaseTransform(project, id, bone.base);
    for (const [prop, kfs] of Object.entries(bone.animate ?? {}) as [AnimatableProperty, ShortKeyframe[] | undefined][]) {
      for (const kf of kfs ?? []) project = setKeyframe(project, { objectId: id, property: prop, time: kf.t, value: kf.value, easing: kf.easing as Easing | undefined, rotationMode: kf.rotationMode });
    }
  }
  return project;
}

function compileObjectsInto(project: Project, objects: ShortObject[]): Project {
  for (const o of objects) {
    if (o.type === 'frames') {
      project = compileFramesInto(project, o);
      continue;
    }
    if (o.type === 'bone') {
      project = compileBoneInto(project, o);
      continue;
    }
    let id: string;
    switch (o.type) {
      case 'rect':
        ({ project, id } = addRect(project, { x: o.x, y: o.y, width: o.width, height: o.height, id: o.id, name: o.name, style: o.style }));
        break;
      case 'ellipse':
        ({ project, id } = addEllipse(project, { x: o.x, y: o.y, width: o.width, height: o.height, id: o.id, name: o.name, style: o.style }));
        break;
      case 'path':
        ({ project, id } = addPath(project, { path: o.path, id: o.id, name: o.name, style: o.style }));
        break;
      case 'image':
        ({ project, id } = addImage(project, { src: o.src, x: o.x, y: o.y, width: o.width, height: o.height, id: o.id, name: o.name }));
        if (o.smoothing !== undefined) {
          if (typeof o.smoothing !== 'boolean') throw new Error('compileShort: image smoothing must be true or false');
          const assetId = project.objects.find((x) => x.id === id)!.assetId;
          project = setBitmapSmoothing(project, assetId, o.smoothing);
        }
        break;
      case 'group': {
        if (!Array.isArray(o.children) || o.children.length === 0) throw new Error('compileShort: a group needs a non-empty children array');
        const before = new Set(project.objects.map((x) => x.id));
        project = compileObjectsInto(project, o.children);
        const members = project.objects.filter((x) => !before.has(x.id) && !x.parentId).map((x) => x.id);
        ({ project, id } = groupObjects(project, members, { id: o.id, name: o.name }));
        break;
      }
      case 'instance':
        if (typeof o.symbol !== 'string') throw new Error('compileShort: an instance needs a symbol id');
        ({ project, id } = placeInstance(project, o.symbol, { id: o.id, name: o.name, x: o.x, y: o.y }));
        break;
      case 'text':
        ({ project, id } = addText(project, { content: o.content, x: o.x, y: o.y, fontSize: o.fontSize, fontFamily: o.fontFamily, textAnchor: o.textAnchor, fill: o.style?.fill, stroke: o.style?.stroke, strokeWidth: o.style?.strokeWidth, id: o.id, name: o.name }));
        project = applyShortRichText(project, id, o);
        if (o.textAnimation) project = setTextAnimation(project, id, o.textAnimation);
        break;
      default:
        throw new Error(`compileShort: unknown object type "${(o as { type?: string }).type}"`);
    }
    if (o.base) project = setBaseTransform(project, id, o.base);
    if (o.anchor) project = setAnchor(project, id, o.anchor);
    if (o.animate) {
      for (const [prop, kfs] of Object.entries(o.animate) as [AnimatableProperty, ShortKeyframe[] | undefined][]) {
        for (const kf of kfs ?? []) {
          project = setKeyframe(project, { objectId: id, property: prop, time: kf.t, value: kf.value, easing: kf.easing as Easing | undefined, rotationMode: kf.rotationMode });
        }
      }
    }
    if (o.trim && (o.type === 'image' || o.type === 'group' || o.type === 'instance')) throw new Error(`compileShort: trim applies to vector shapes, not ${o.type}s`);
    if (o.trim) {
      const { animate: trimAnimate, ...base } = o.trim;
      if (Object.keys(base).length > 0) project = setTrim(project, id, base);
      for (const [prop, kfs] of Object.entries(trimAnimate ?? {}) as [TrimProperty, ShortKeyframe[] | undefined][]) {
        for (const kf of kfs ?? []) {
          project = setTrimKeyframe(project, { objectId: id, prop, time: kf.t, value: kf.value, easing: kf.easing as Easing | undefined });
        }
      }
    }
    if (o.repeat) project = setRepeat(project, id, o.repeat);
    project = applyMaskFields(project, id, o);
    project = applyFilterFields(project, id, o.filters);
    project = applyModifierFields(project, id, o.modifiers);
    project = applyDriverFields(project, id, o.drivers);
    for (const b of o.behaviors ?? []) {
      ({ project } = addBehavior(project, id, {
        event: b.event,
        ...(b.key !== undefined ? { key: b.key } : {}),
        ...(b.sceneId !== undefined ? { sceneId: b.sceneId } : {}),
        actions: b.actions as BehaviorAction[],
        ...(b.id !== undefined ? { id: b.id } : {}),
      }));
    }
  }
  return project;
}

/** Every doc shape (at any depth: bone children, frames keys) that asks for a skin. */
function skinRequests(objects: ShortObject[], out: Array<{ id: string; bones: string[] }> = []): Array<{ id: string; bones: string[] }> {
  for (const o of objects) {
    if (o.type === 'bone') skinRequests((o.children ?? []) as ShortObject[], out);
    else if (o.type === 'group') skinRequests(o.children ?? [], out);
    else if (o.type === 'instance') continue;
    else if (o.type === 'frames') for (const k of o.keys) skinRequests(k.objects, out);
    else if (o.skin !== undefined) {
      if (!Array.isArray(o.skin) || !o.skin.every((b) => typeof b === 'string')) throw new Error('compileShort: skin must be an array of bone ids');
      if (!o.id) throw new Error('compileShort: a skinned shape needs an id');
      out.push({ id: o.id, bones: o.skin });
    }
  }
  return out;
}

/** Compile a scene's objects, then bind the skins (bones may come later in the doc). */
function compileSceneObjects(project: Project, objects: ShortObject[]): Project {
  project = compileObjectsInto(project, objects);
  for (const r of skinRequests(objects)) project = bindSkin(project, r.id, r.bones, { atRest: true });
  return project;
}

function compileCameraInto(project: Project, camera: ShortCamera): Project {
  if (camera.base) project = setCamera(project, camera.base);
  if (camera.animate) {
    for (const [axis, kfs] of Object.entries(camera.animate) as [CameraAxis, ShortKeyframe[] | undefined][]) {
      for (const kf of kfs ?? []) {
        project = setCameraKeyframe(project, { axis, time: kf.t, value: kf.value, easing: kf.easing as Easing | undefined });
      }
    }
  }
  for (const [axis, m] of Object.entries(camera.modifiers ?? {}) as [CameraAxis, PropertyModifier | undefined][]) {
    if (m) project = setCameraModifier(project, axis, { wiggle: m.wiggle, loop: m.loop });
  }
  return project;
}

/** Canonical clip order — (startTime, then id) — applied on BOTH sides of the DSL boundary.
 *  The flat `audioClips` array can interleave lanes in ways the per-track grouping of the DSL
 *  schema cannot represent, so round-tripping would otherwise permute the array unpredictably.
 *  Mixing sums clips order-independently and the lanes UI positions by time, so array order
 *  carries no meaning — canonicalizing makes DSL text and project both fixed points after one
 *  pass. */
const clipOrder = (a: { startTime: number; id: string }, b: { startTime: number; id: string }): number =>
  a.startTime - b.startTime || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Audio is project-level (the master timeline), never scene-scoped — compiled AFTER
 *  objects/scenes, straight onto the final project, regardless of whether `doc.scenes` was used. */
function compileAudioInto(project: Project, audio: ShortAudio): Project {
  for (const t of audio.tracks ?? []) {
    let trackId: string;
    ({ project, id: trackId } = addAudioTrack(project, { id: t.id, name: t.name, gain: t.gain, pan: t.pan, filter: t.filter }));
    for (const c of t.clips ?? []) {
      ({ project } = addAudioClip(project, { assetId: c.asset, trackId, at: c.at, inPoint: c.in, outPoint: c.out, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, id: c.id, sync: c.sync, repeat: c.repeat, loop: c.loop }));
    }
  }
  for (const c of audio.clips ?? []) {
    ({ project } = addAudioClip(project, { assetId: c.asset, at: c.at, inPoint: c.in, outPoint: c.out, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, id: c.id, sync: c.sync, repeat: c.repeat, loop: c.loop }));
  }
  return { ...project, audioClips: [...project.audioClips].sort(clipOrder) };
}

/** M9 interactivity is project-level (never scene-scoped, same reasoning as audio) — compiled
 *  AFTER objects/scenes/audio, straight onto the final project. Variables before handlers so a
 *  handler's guard/args referencing a declared variable never race the declaration (compile order
 *  doesn't actually matter for validate, but mirrors natural authoring order). */
function compileInteractionsInto(project: Project, interactions: ShortInteractions): Project {
  for (const v of interactions.variables ?? []) {
    project = setVariable(project, v.name, v.initial);
  }
  for (const b of interactions.handlers ?? []) {
    ({ project } = addBehavior(project, null, {
      event: b.event,
      ...(b.key !== undefined ? { key: b.key } : {}),
      ...(b.sceneId !== undefined ? { sceneId: b.sceneId } : {}),
      actions: b.actions as BehaviorAction[],
      ...(b.id !== undefined ? { id: b.id } : {}),
    }));
  }
  return project;
}

/** Add each `doc.symbols` entry to the library, in order (a symbol may use earlier ones). */
/** A DSL clip as a model clip (symbol sounds; timeline clips go through `addAudioClip`). */
function shortToClip(c: ShortAudioClip): AudioClip {
  return withSound(
    {
      id: c.id ?? newId(),
      assetId: c.asset,
      startTime: c.at,
      inPoint: c.in,
      outPoint: c.out,
      volume: c.volume ?? 1,
      ...(c.fadeIn !== undefined ? { fadeIn: c.fadeIn } : {}),
      ...(c.fadeOut !== undefined ? { fadeOut: c.fadeOut } : {}),
    },
    { sync: c.sync, repeat: c.repeat, loop: c.loop },
  );
}

/** A model clip in DSL form. */
function clipToShortClip(c: AudioClip): ShortAudioClip {
  return {
    id: c.id,
    asset: c.assetId,
    at: c.startTime,
    in: c.inPoint,
    out: c.outPoint,
    ...(c.volume !== 1 ? { volume: c.volume } : {}),
    ...(c.fadeIn !== undefined ? { fadeIn: c.fadeIn } : {}),
    ...(c.fadeOut !== undefined ? { fadeOut: c.fadeOut } : {}),
    ...(c.sync !== undefined ? { sync: c.sync } : {}),
    ...(c.repeat !== undefined ? { repeat: c.repeat } : {}),
    ...(c.loop ? { loop: true as const } : {}),
  };
}

function compileSymbolsInto(project: Project, symbols: ShortSymbol[]): Project {
  for (const sym of symbols) {
    if (!sym || typeof sym.id !== 'string' || !sym.id) throw new Error('compileShort: each symbol needs an id');
    if (!Array.isArray(sym.objects)) throw new Error(`compileShort: symbol "${sym.id}" needs an objects array`);
    if (project.assets.some((a) => a.id === sym.id)) throw new Error(`compileShort: symbol id "${sym.id}" is taken`);
    let view: Project = { ...project, objects: [], camera: undefined, scenes: undefined };
    view = compileSceneObjects(view, sym.objects);
    const box = sceneContentAABB(view.objects, view.assets, 0);
    const asset = createSymbolAsset({
      id: sym.id,
      name: sym.name ?? sym.id,
      objects: view.objects,
      width: box ? box.maxX - box.minX : 0,
      height: box ? box.maxY - box.minY : 0,
    });
    const extras: Partial<SymbolAsset> = {};
    if (sym.button) extras.button = true;
    if (sym.sounds?.length) extras.audioClips = sym.sounds.map(shortToClip);
    if (sym.buttonSounds && Object.keys(sym.buttonSounds).length) extras.buttonSounds = { ...sym.buttonSounds };
    project = { ...project, assets: [...view.assets, { ...asset, ...extras }] };
  }
  return project;
}

/** Compile a declarative short into a `Project`. Fails loud on malformed input (a programmatic
 *  caller — and an agent — want a clear error, not a half-built project). */
export function compileShort(input: ShortDoc): Project {
  if (!input) throw new Error('compileShort: missing doc');
  if (input.eases !== undefined && !Array.isArray(input.eases)) throw new Error('compileShort: doc.eases must be an array');
  const { doc, eases } = resolveDocEases(input);
  const project = compileShortResolved(doc);
  return eases.length ? { ...project, eases } : project;
}

function compileShortResolved(doc: ShortDoc): Project {
  if (doc.scenes && doc.objects && doc.objects.length) {
    throw new Error('compileShort: doc.objects and doc.scenes are mutually exclusive');
  }
  if (doc.symbols !== undefined && !Array.isArray(doc.symbols)) throw new Error('compileShort: doc.symbols must be an array');
  if (doc.scenes) {
    let project = compileSymbolsInto(compileDataInto(createProject(doc.meta ?? {}), doc.data), doc.symbols ?? []);
    const scenes: Scene[] = [];
    for (const sc of doc.scenes) {
      if (!Array.isArray(sc.objects)) throw new Error('compileShort: each scene needs an objects array');
      if (typeof sc.duration !== 'number') throw new Error('compileShort: each scene needs a numeric duration');
      let view: Project = { ...project, objects: [], camera: undefined };  // carry accumulated global assets
      view = compileSceneObjects(view, sc.objects);
      if (sc.camera) view = compileCameraInto(view, sc.camera);
      const markers = compileMarkers(sc.markers, 'scene');
      scenes.push(withNotes({
        id: newId(),
        name: sc.name ?? `Scene ${scenes.length + 1}`,
        objects: view.objects,
        duration: sc.duration,
        ...(view.camera ? { camera: view.camera } : {}),
        ...(sc.transitionIn ? { transitionIn: sc.transitionIn } : {}),
        ...(markers ? { markers } : {}),
      } as Scene, { notes: sc.notes, tags: sc.tags }));
      project = { ...project, assets: view.assets };  // accumulate global assets
    }
    project = { ...project, objects: [], camera: undefined, scenes };
    if (doc.audio) project = compileAudioInto(project, doc.audio);
    if (doc.interactions) project = compileInteractionsInto(project, doc.interactions);
    return bakeProjectSprings(applyDocNotes(project, doc));
  }
  if (!Array.isArray(doc.objects)) throw new Error('compileShort: doc.objects must be an array');
  let project = compileSceneObjects(compileSymbolsInto(compileDataInto(createProject(doc.meta ?? {}), doc.data), doc.symbols ?? []), doc.objects);
  if (doc.camera) project = compileCameraInto(project, doc.camera);
  if (doc.audio) project = compileAudioInto(project, doc.audio);
  if (doc.interactions) project = compileInteractionsInto(project, doc.interactions);
  return bakeProjectSprings(applyDocNotes(project, doc));
}

/** Compile ShortDoc objects INTO an existing project's object list (roadmap 15 slice 6: drop a
 *  built character or any DSL snippet into a document that is already open). Instances may use
 *  the project's library symbols. Ids already in use are refused before anything is added. */
export function addShortObjects(project: Project, objects: ShortObject[]): Project {
  if (!Array.isArray(objects)) throw new Error('addShortObjects: objects must be an array');
  const taken = new Set(project.objects.map((o) => o.id));
  const walk = (list: ShortObject[]) => {
    for (const o of list) {
      if (o.id !== undefined && taken.has(o.id)) throw new Error(`addShortObjects: id "${o.id}" is already in use`);
      if (o.id !== undefined) taken.add(o.id);
      if (o.type === 'group') walk(o.children ?? []);
      else if (o.type === 'bone') walk((o.children ?? []) as ShortObject[]);
    }
  };
  walk(objects);
  return bakeProjectSprings(compileSceneObjects(project, objects));
}

const DEFAULT_BASE: Transform2D = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };

/** A base's non-zero skew and 3D rotation (optional fields, absent = 0), for decompile. */
function skewBase(b: Transform2D): Partial<Transform2D> {
  return {
    ...(b.skewX ? { skewX: b.skewX } : {}),
    ...(b.skewY ? { skewY: b.skewY } : {}),
    ...(b.rotationX ? { rotationX: b.rotationX } : {}),
    ...(b.rotationY ? { rotationY: b.rotationY } : {}),
  };
}

// --- decompile helpers ---

/** Builder anchor defaults (vector shapes: fraction bbox-centre; text: absolute origin) —
 *  `anchor` is emitted only when the object differs, and `mode` only when IT differs, mirroring
 *  the base/animate non-default convention so compile→decompile→compile round-trips. */
function decompileAnchor(o: SceneObject, kind: 'vector' | 'text'): { x: number; y: number; mode?: AnchorMode } | undefined {
  const def = kind === 'text' ? { mode: 'absolute' as const, x: 0, y: 0 } : { mode: 'fraction' as const, x: 0.5, y: 0.5 };
  const mode: AnchorMode = o.anchorMode ?? 'absolute';
  if (mode === def.mode && o.anchorX === def.x && o.anchorY === def.y) return undefined;
  return { x: o.anchorX, y: o.anchorY, ...(mode !== def.mode ? { mode } : {}) };
}

/** Inverse of the `addBehavior` compile loop: ids ALWAYS emitted (mirrors `decompileAudio`'s
 *  `id: c.id` convention), key/sceneId/args/if conditional-spread. */
function decompileBehaviors(behaviors: Behavior[]): ShortBehavior[] {
  return behaviors.map((b) => ({
    id: b.id,
    event: b.event,
    ...(b.key !== undefined ? { key: b.key } : {}),
    ...(b.sceneId !== undefined ? { sceneId: b.sceneId } : {}),
    actions: b.actions.map((a) => ({
      kind: a.kind,
      ...(a.args !== undefined ? { args: a.args } : {}),
      ...(a.if !== undefined ? { if: a.if } : {}),
    })),
  }));
}

/** True when `o` sits (at any depth) inside a frame-by-frame layer. */
function inFrameLayer(o: SceneObject, byId: Map<string, SceneObject>): boolean {
  const seen = new Set<string>(); // a looping parent chain (validate's parent-cycle) must not hang
  for (let p = o.parentId ? byId.get(o.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
    seen.add(p.id);
    if (p.frames) return true;
  }
  return false;
}

/** True when `o` hangs (at any depth) under a bone — written inside that bone's tree. */
function insideBone(o: SceneObject, byId: Map<string, SceneObject>): boolean {
  const seen = new Set<string>();
  for (let p = o.parentId ? byId.get(o.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
    seen.add(p.id);
    if (isBone(p)) return true;
  }
  return false;
}

/** Inverse of `compileBoneInto`: the bone, its pose, and its children (child bones and attached
 *  drawings, in the bone's own — rest — space) in stacking order. */
function decompileBone(project: Project, all: SceneObject[], b: SceneObject & { bone: NonNullable<SceneObject['bone']> }): ShortBone {
  const animate: ShortAnimate = {};
  for (const [prop, track] of Object.entries(b.tracks)) {
    if (track && track.length) animate[prop as AnimatableProperty] = track.map((k) => ({ t: k.time, value: k.value, ...(k.easing !== 'linear' ? { easing: k.easing } : {}), ...(k.rotationMode === 'raw' ? { rotationMode: 'raw' as const } : {}) }));
  }
  const base: Partial<Transform2D> = {};
  for (const k of Object.keys(DEFAULT_BASE) as (keyof Transform2D)[]) if (b.base[k] !== DEFAULT_BASE[k]) base[k] = b.base[k];
  Object.assign(base, skewBase(b.base));
  const children = decompileObjects({ ...project, objects: all.filter((o) => o.parentId === b.id) }, all, true) as Array<ShortBone | ShortShape>;
  return {
    type: 'bone',
    id: b.id,
    name: b.name,
    x: b.anchorX,
    y: b.anchorY,
    length: b.bone.length,
    ...(b.bone.angle !== 0 ? { angle: b.bone.angle } : {}),
    ...(b.bone.min !== undefined ? { min: b.bone.min } : {}),
    ...(b.bone.max !== undefined ? { max: b.bone.max } : {}),
    ...(b.bone.pinned ? { pinned: true } : {}),
    ...(b.bone.spring && b.bone.spring.strength > 0 ? { spring: { strength: b.bone.spring.strength, damping: b.bone.spring.damping } } : {}),
    ...(Object.keys(base).length ? { base } : {}),
    ...(Object.keys(animate).length ? { animate } : {}),
    ...(children.length ? { children } : {}),
    ...notesFieldsOf(b),
  };
}

/** True when `o` sits (at any depth) inside a plain group (not a frame layer or bone). */
function insideGroup(o: SceneObject, byId: Map<string, SceneObject>): boolean {
  const seen = new Set<string>();
  for (let p = o.parentId ? byId.get(o.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
    seen.add(p.id);
    if (p.isGroup && !p.frames && !isBone(p)) return true;
  }
  return false;
}

function animateOf(o: SceneObject): ShortAnimate {
  const animate: ShortAnimate = {};
  for (const [prop, track] of Object.entries(o.tracks)) {
    if (track && track.length) animate[prop as AnimatableProperty] = track.map((k) => ({ t: k.time, value: k.value, ...(k.easing !== 'linear' ? { easing: k.easing } : {}), ...(k.rotationMode === 'raw' ? { rotationMode: 'raw' as const } : {}) }));
  }
  return animate;
}

/** Every non-default base field, position included. */
function fullBaseOf(o: SceneObject): Partial<Transform2D> {
  const base: Partial<Transform2D> = {};
  for (const k of Object.keys(DEFAULT_BASE) as (keyof Transform2D)[]) if (o.base[k] !== DEFAULT_BASE[k]) base[k] = o.base[k];
  return Object.assign(base, skewBase(o.base));
}

/** Inverse of the `group` compile case: the group's own pivot, pose and children (in its space). */
function decompileGroup(project: Project, all: SceneObject[], g: SceneObject): ShortGroup {
  const children = decompileObjects({ ...project, objects: all.filter((o) => o.parentId === g.id) }, all, true);
  const base = fullBaseOf(g);
  const animate = animateOf(g);
  return {
    type: 'group',
    id: g.id,
    name: g.name,
    anchor: { x: g.anchorX, y: g.anchorY },
    ...(Object.keys(base).length ? { base } : {}),
    ...(Object.keys(animate).length ? { animate } : {}),
    ...(g.behaviors?.length ? { behaviors: decompileBehaviors(g.behaviors) } : {}),
    ...maskFieldsOf(g),
    ...filterFieldsOf(g),
    children,
  };
}

/** Inverse of the `instance` compile case. The pivot is written only when it isn't the content's
 *  centre (where `placeInstance` puts it). */
function decompileInstance(project: Project, o: SceneObject, symbol: SymbolAsset): ShortInstance {
  const box = sceneContentAABB(symbol.objects, project.assets, 0);
  const cx = box ? (box.minX + box.maxX) / 2 : 0;
  const cy = box ? (box.minY + box.maxY) / 2 : 0;
  const base = fullBaseOf(o);
  const animate = animateOf(o);
  return {
    type: 'instance',
    symbol: symbol.id,
    id: o.id,
    name: o.name,
    ...(o.anchorX !== cx || o.anchorY !== cy ? { anchor: { x: o.anchorX, y: o.anchorY } } : {}),
    ...(Object.keys(base).length ? { base } : {}),
    ...(Object.keys(animate).length ? { animate } : {}),
    ...(o.behaviors?.length ? { behaviors: decompileBehaviors(o.behaviors) } : {}),
    ...maskFieldsOf(o),
    ...filterFieldsOf(o),
  };
}

/** Library symbols in dependency order (a symbol after every symbol it places). */
function decompileSymbols(project: Project): ShortSymbol[] | undefined {
  const syms = project.assets.filter((a): a is SymbolAsset => a.kind === 'symbol');
  if (!syms.length) return undefined;
  const byId = new Map(syms.map((s) => [s.id, s] as const));
  const ordered: SymbolAsset[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (s: SymbolAsset): void => {
    if (state.get(s.id)) return; // done, or a cycle (left for validate to report)
    state.set(s.id, 'visiting');
    for (const o of s.objects) {
      const dep = byId.get(o.assetId);
      if (dep) visit(dep);
    }
    state.set(s.id, 'done');
    ordered.push(s);
  };
  syms.forEach(visit);
  return ordered.map((s) => ({
    id: s.id,
    name: s.name,
    ...(s.button ? { button: true } : {}),
    ...(s.audioClips?.length ? { sounds: s.audioClips.map(clipToShortClip) } : {}),
    ...(s.buttonSounds && Object.keys(s.buttonSounds).length ? { buttonSounds: { ...s.buttonSounds } } : {}),
    objects: decompileObjects({ ...project, objects: s.objects, camera: undefined, scenes: undefined }),
  }));
}

/** Inverse of `compileFramesInto`: one key entry per key (id always, label when set), each with
 *  the key's direct drawable children decompiled in layer space. */
function decompileFrames(project: Project, layer: SceneObject): ShortFrames {
  const frames = layer.frames!;
  // A tweened key is written as its START drawing plus `tween` (compile re-bakes the morph), so
  // un-bake each tween first: drawings go back to static paths, objects the tween created vanish.
  for (const k of frames.keys) {
    if (!k.tween) continue;
    const r = removeTweenOp(project.objects, project.assets, layer.id, k.id);
    project = { ...project, objects: r.objects, assets: r.assets };
  }
  const tweenOf = (k: FrameKey): ShortTween | undefined => {
    if (!k.tween) return undefined;
    const easing = k.tween.easing && k.tween.easing !== 'linear' ? k.tween.easing : undefined;
    const hints = k.tween.hints?.length ? k.tween.hints : undefined;
    return easing || hints ? { ...(easing ? { easing } : {}), ...(hints ? { hints } : {}) } : 'shape';
  };
  return {
    type: 'frames',
    id: layer.id,
    name: layer.name,
    ...(layer.base.x !== 0 ? { x: layer.base.x } : {}),
    ...(layer.base.y !== 0 ? { y: layer.base.y } : {}),
    end: frames.end,
    keys: frames.keys.map((k) => ({
      time: k.time,
      id: k.id,
      ...(k.label ? { label: k.label } : {}),
      ...(tweenOf(k) ? { tween: tweenOf(k) } : {}),
      objects: decompileObjects({ ...project, objects: project.objects.filter((o) => o.parentId === layer.id && o.frameKeyId === k.id) }) as ShortShape[],
    })),
    ...maskFieldsOf(layer),
    ...filterFieldsOf(layer),
  };
}

/** `all` is the whole object list (for walking into bone trees); `nested` = `project.objects` is
 *  one bone's direct children, already scoped by the caller. */
function decompileObjects(project: Project, all: SceneObject[] = project.objects, nested = false): ShortObject[] {
  const objects: ShortObject[] = [];
  const byId = new Map(project.objects.map((o) => [o.id, o] as const));
  const allById = new Map(all.map((o) => [o.id, o] as const));
  for (const o of [...project.objects].sort((a, b) => a.zOrder - b.zOrder)) {
    if (!nested && (insideBone(o, allById) || insideGroup(o, allById))) continue;
    if (isBone(o)) {
      if (!inFrameLayer(o, allById)) objects.push(decompileBone(project, all, o));
      continue;
    }
    if (o.isGroup && o.frames) {
      if (!inFrameLayer(o, byId)) objects.push(decompileFrames(project, o));
      continue;
    }
    if (o.isGroup) {
      if (!inFrameLayer(o, byId)) objects.push(decompileGroup(project, all, o));
      continue;
    }
    if (inFrameLayer(o, byId)) continue;
    const asset = project.assets.find((a) => a.id === o.assetId);
    if (asset?.kind === 'symbol') {
      objects.push(decompileInstance(project, o, asset));
      continue;
    }
    if (!asset || (asset.kind !== 'vector' && asset.kind !== 'text' && asset.kind !== 'image')) continue; // DSL-representable: vector shapes, text, images

    const animate: ShortAnimate = {};
    for (const [prop, track] of Object.entries(o.tracks)) {
      if (track && track.length) animate[prop as AnimatableProperty] = track.map((k) => ({ t: k.time, value: k.value, ...(k.easing !== 'linear' ? { easing: k.easing } : {}), ...(k.rotationMode === 'raw' ? { rotationMode: 'raw' as const } : {}) }));
    }
    // Non-default, non-positional base fields (x/y live in the shape's top-level coords).
    const base: Partial<Transform2D> = {};
    for (const k of ['scaleX', 'scaleY', 'rotation', 'opacity'] as (keyof Transform2D)[]) {
      if (o.base[k] !== DEFAULT_BASE[k]) base[k] = o.base[k];
    }
    Object.assign(base, skewBase(o.base));

    // Trim path (draw-on window): only non-default base fields + only non-empty tracks are emitted,
    // and easing only when non-linear — mirrors the `animate` convention above so a round-trip
    // (compile -> decompile -> compile) reproduces the same doc.
    let trim: ShortTrim | undefined;
    if (o.trim) {
      const trimAnimate: NonNullable<ShortTrim['animate']> = {};
      for (const prop of ['start', 'end', 'offset'] as const) {
        const track = o.trim[TRIM_TRACK_KEYS[prop]];
        if (track && track.length) {
          trimAnimate[prop] = track.map((k) => ({ t: k.time, value: k.value, ...(k.easing !== 'linear' ? { easing: k.easing } : {}), ...(k.rotationMode === 'raw' ? { rotationMode: 'raw' as const } : {}) }));
        }
      }
      trim = {
        ...(o.trim.start !== 0 ? { start: o.trim.start } : {}),
        ...(o.trim.end !== 1 ? { end: o.trim.end } : {}),
        ...(o.trim.offset !== 0 ? { offset: o.trim.offset } : {}),
        ...(Object.keys(trimAnimate).length ? { animate: trimAnimate } : {}),
      };
    }

    if (asset.kind === 'image') {
      // (x, y) / width / height are the displayed box (see addImage); scale lives in them, not base.
      const { scaleX, scaleY } = o.base;
      const ax = asset.width / 2;
      const ay = asset.height / 2;
      const imgBase: Partial<Transform2D> = {};
      for (const k of ['rotation', 'opacity'] as (keyof Transform2D)[]) if (o.base[k] !== DEFAULT_BASE[k]) imgBase[k] = o.base[k];
      Object.assign(imgBase, skewBase(o.base));
      const defAnchor = o.anchorX === ax && o.anchorY === ay && (o.anchorMode ?? 'absolute') === 'absolute';
      objects.push({
        type: 'image',
        src: asset.dataUrl,
        ...(asset.smoothing === false ? { smoothing: false } : {}),
        x: o.base.x + ax - ax * scaleX,
        y: o.base.y + ay - ay * scaleY,
        ...(scaleX !== 1 ? { width: asset.width * scaleX } : {}),
        ...(scaleY !== 1 ? { height: asset.height * scaleY } : {}),
        id: o.id,
        name: o.name,
        ...(defAnchor ? {} : { anchor: { x: o.anchorX, y: o.anchorY, ...(o.anchorMode && o.anchorMode !== 'absolute' ? { mode: o.anchorMode } : {}) } }),
        ...(Object.keys(imgBase).length ? { base: imgBase } : {}),
        ...(Object.keys(animate).length ? { animate } : {}),
        ...(o.repeat ? { repeat: o.repeat } : {}),
        ...(o.behaviors?.length ? { behaviors: decompileBehaviors(o.behaviors) } : {}),
        ...maskFieldsOf(o),
        ...filterFieldsOf(o),
      });
      continue;
    }

    const anchor = decompileAnchor(o, asset.kind);

    if (asset.kind === 'text') {
      objects.push({
        type: 'text',
        content: asset.content,
        x: o.base.x,
        y: o.base.y,
        fontSize: asset.fontSize,
        ...(asset.fontFamily ? { fontFamily: asset.fontFamily } : {}),
        ...(asset.textAnchor ? { textAnchor: asset.textAnchor } : {}),
        id: o.id,
        name: o.name,
        style: { fill: asset.fill, ...(asset.stroke ? { stroke: asset.stroke } : {}), ...(asset.strokeWidth !== undefined ? { strokeWidth: asset.strokeWidth } : {}) },
        ...(anchor ? { anchor } : {}),
        ...(Object.keys(base).length ? { base } : {}),
        ...(Object.keys(animate).length ? { animate } : {}),
        ...(trim ? { trim } : {}),
        ...(o.repeat ? { repeat: o.repeat } : {}),
        ...(o.behaviors?.length ? { behaviors: decompileBehaviors(o.behaviors) } : {}),
        ...(o.textAnimator ? { textAnimation: structuredClone(o.textAnimator) } : {}),
        ...richTextFieldsOf(asset),
        ...maskFieldsOf(o),
        ...filterFieldsOf(o),
      });
      continue;
    }

    const common: ShortObjectCommon = {
      id: o.id,
      name: o.name,
      style: { ...asset.style },
      ...(anchor ? { anchor } : {}),
      ...(Object.keys(base).length ? { base } : {}),
      ...(Object.keys(animate).length ? { animate } : {}),
      ...(trim ? { trim } : {}),
      ...(o.repeat ? { repeat: o.repeat } : {}),
      ...(o.behaviors?.length ? { behaviors: decompileBehaviors(o.behaviors) } : {}),
      ...maskFieldsOf(o),
      ...filterFieldsOf(o),
    };

    if (asset.shapeType === 'rect' && o.shapeBase) {
      objects.push({ type: 'rect', x: o.base.x, y: o.base.y, width: o.shapeBase.width ?? 0, height: o.shapeBase.height ?? 0, ...common });
    } else if (asset.shapeType === 'ellipse' && o.shapeBase) {
      objects.push({ type: 'ellipse', x: o.base.x, y: o.base.y, width: (o.shapeBase.radiusX ?? 0) * 2, height: (o.shapeBase.radiusY ?? 0) * 2, ...common });
    } else if (asset.shapeType === 'path' && asset.path) {
      // A path has no top-level x/y — its position lives in base. The asset path is normalized to
      // local origin, so carry base.x/y (plus any non-default scale/rotation/opacity) back in `base`.
      objects.push({
        type: 'path',
        path: asset.path,
        id: o.id,
        name: o.name,
        ...(o.skin ? { skin: o.skin.bones } : {}),
        style: { ...asset.style },
        ...(anchor ? { anchor } : {}),
        base: { ...base, x: o.base.x, y: o.base.y },
        ...(Object.keys(animate).length ? { animate } : {}),
        ...(trim ? { trim } : {}),
        ...(o.repeat ? { repeat: o.repeat } : {}),
        ...(o.behaviors?.length ? { behaviors: decompileBehaviors(o.behaviors) } : {}),
        ...maskFieldsOf(o),
        ...filterFieldsOf(o),
      });
    }
  }
  return objects;
}

function decompileCamera(camera: Camera): ShortCamera {
  const animate: NonNullable<ShortCamera['animate']> = {};
  for (const axis of ['x', 'y', 'zoom', 'rotation'] as CameraAxis[]) {
    const track = camera.tracks[axis];
    if (track && track.length) animate[axis] = track.map((k) => ({ t: k.time, value: k.value, ...(k.easing !== 'linear' ? { easing: k.easing } : {}), ...(k.rotationMode === 'raw' ? { rotationMode: 'raw' as const } : {}) }));
  }
  return {
    base: { ...camera.base },
    ...(Object.keys(animate).length ? { animate } : {}),
    ...(camera.modifiers ? { modifiers: structuredClone(camera.modifiers) } : {}),
  };
}

/** Inverse of `compileAudioInto`: emits `audio` only when there is something to emit (a clip or a
 *  track). Ids are ALWAYS emitted (mirrors `decompileObjects`'s `id: o.id` convention), so a
 *  compile→decompile→compile round-trip reproduces the same ids. Untracked clips (no `trackId`,
 *  or a dangling one) land in the top-level default lane, same grouping as `describeProject`'s
 *  audio summary. */
function decompileAudio(project: Project): ShortAudio | undefined {
  const tracks = project.audioTracks ?? [];
  if (project.audioClips.length === 0 && tracks.length === 0) return undefined;
  const trackIds = new Set(tracks.map((t) => t.id));

  const clipToShort = clipToShortClip;

  const shortTracks = tracks.map((t) => {
    const clips = project.audioClips.filter((c) => c.trackId === t.id).sort(clipOrder).map(clipToShort);
    return {
      id: t.id,
      name: t.name,
      gain: t.gain,
      ...(t.pan !== undefined ? { pan: t.pan } : {}),
      ...(t.filter !== undefined ? { filter: t.filter } : {}),
      ...(clips.length ? { clips } : {}),
    };
  });

  const untracked = project.audioClips
    .filter((c) => !c.trackId || !trackIds.has(c.trackId))
    .sort(clipOrder)
    .map(clipToShort);

  return {
    ...(shortTracks.length ? { tracks: shortTracks } : {}),
    ...(untracked.length ? { clips: untracked } : {}),
  };
}

/** Inverse of `compileInteractionsInto`: emits `interactions` only when there's a declared
 *  variable or a global handler to emit — mirrors `decompileAudio`'s "only when non-empty"
 *  convention. Ids on handlers ALWAYS emitted (`decompileBehaviors`). */
function decompileInteractions(project: Project): ShortInteractions | undefined {
  const model = project.interactions;
  if (!model) return undefined;
  const variables = model.variables?.length ? model.variables.map((v) => ({ name: v.name, initial: v.initial })) : undefined;
  const handlers = model.handlers?.length ? decompileBehaviors(model.handlers) : undefined;
  if (!variables && !handlers) return undefined;
  return { ...(variables ? { variables } : {}), ...(handlers ? { handlers } : {}) };
}

function decompileMarkers(markers: TimeMarker[]): ShortMarker[] {
  return markers.map((m) => ({ t: m.time, label: m.label, id: m.id }));
}

/** Doc / scene markers (roadmap 15 slice 7), checked and normalized. */
function compileMarkers(raw: ShortMarker[] | undefined, where: string): TimeMarker[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new Error(`compileShort: ${where} markers must be an array`);
  for (const m of raw) {
    if (!m || typeof m.t !== 'number' || !Number.isFinite(m.t) || m.t < 0) throw new Error(`compileShort: ${where} marker needs a time t of 0 or more`);
    if (typeof m.label !== 'string' || !m.label.trim()) throw new Error(`compileShort: ${where} marker needs a label`);
  }
  return normalizeMarkers(raw.map((m, i) => ({ id: m.id ?? `marker-${i + 1}`, time: m.t, label: m.label })));
}

/** Document notes/tags and single-scene markers onto a compiled project. */
function applyDocNotes(project: Project, doc: ShortDoc): Project {
  if (doc.notes !== undefined || doc.tags !== undefined) project = setDocumentNotes(project, { notes: doc.notes, tags: doc.tags });
  if (doc.markers !== undefined) {
    if (doc.scenes) throw new Error('compileShort: with scenes, markers go on each scene');
    const markers = compileMarkers(doc.markers, 'doc');
    if (markers) project = { ...project, markers };
  }
  if (doc.publish !== undefined) {
    if (!doc.publish || typeof doc.publish !== 'object' || Array.isArray(doc.publish)) throw new Error('compileShort: publish must be an object like { html: { scale: "fill" } }');
    if (doc.publish.html !== undefined) project = setPublishSettings(project, doc.publish.html, { replace: true });
  }
  return project;
}

/** Best-effort inverse: a `ShortDoc` that recompiles to an equivalent project. Covers the
 *  DSL-authorable subset (shapes, text, images, frame layers, bones, groups, symbols and their
 *  instances) plus audio/interactions; svg objects are skipped. `compileShort(decompileProject(p))` round-trips for projects built from
 *  the DSL. */
export function decompileProject(source: Project): ShortDoc {
  const project = unbakeDrivers(source);
  const data = decompileData(project);
  const meta = { name: project.meta.name, width: project.meta.width, height: project.meta.height, fps: project.meta.fps, loop: project.meta.loop, duration: project.meta.duration, durationMode: project.meta.durationMode };
  const audio = decompileAudio(project);
  const interactions = decompileInteractions(project);
  const symbols = decompileSymbols(project);
  if (project.scenes) {
    const scenes: ShortScene[] = project.scenes.map((s) => ({
      ...(s.name ? { name: s.name } : {}),
      duration: s.duration,
      objects: decompileObjects({ ...project, objects: s.objects, camera: s.camera, scenes: undefined }),
      ...(s.camera ? { camera: decompileCamera(s.camera) } : {}),
      ...(s.transitionIn && s.transitionIn.kind !== 'cut' ? { transitionIn: s.transitionIn } : {}),
      ...notesFieldsOf(s),
      ...(s.markers?.length ? { markers: decompileMarkers(s.markers) } : {}),
    }));
    return { meta, ...(data ? { data } : {}), ...(symbols ? { symbols } : {}), scenes, ...(audio ? { audio } : {}), ...(interactions ? { interactions } : {}), ...notesFieldsOf(project), ...(project.publish?.html ? { publish: { html: { ...project.publish.html } } } : {}), ...(project.eases?.length ? { eases: project.eases.map((e) => ({ name: e.name, easing: { ...e.easing } })) } : {}) };
  }
  const doc: ShortDoc = { meta, ...(data ? { data } : {}), ...(symbols ? { symbols } : {}), objects: decompileObjects(project) };
  if (project.camera) doc.camera = decompileCamera(project.camera);
  if (audio) doc.audio = audio;
  if (interactions) doc.interactions = interactions;
  Object.assign(doc, notesFieldsOf(project));
  if (project.markers?.length) doc.markers = decompileMarkers(project.markers);
  if (project.publish?.html) doc.publish = { html: { ...project.publish.html } };
  if (project.eases?.length) doc.eases = project.eases.map((e) => ({ name: e.name, easing: { ...e.easing } }));
  return doc;
}

const RICH_TEXT_KEYS = ['width', 'align', 'lineHeight', 'paragraphSpacing', 'bold', 'italic', 'underline', 'letterSpacing', 'styles', 'field'] as const;

/** Rich text fields of a ShortText onto its new asset (breaks baked with the registered metrics). */
function applyShortRichText(project: Project, id: string, o: ShortText): Project {
  if (!RICH_TEXT_KEYS.some((k) => o[k] !== undefined)) return project;
  const obj = project.objects.find((x) => x.id === id)!;
  return {
    ...project,
    assets: project.assets.map((a) => {
      if (a.id !== obj.assetId || a.kind !== 'text') return a;
      const next: TextAsset = { ...a };
      for (const k of RICH_TEXT_KEYS) if (o[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = structuredClone(o[k]);
      return withMeasuredBreaks(next);
    }),
  };
}

/** The rich text fields of a text asset, for the DSL (breaks are re-baked on compile). */
function richTextFieldsOf(a: TextAsset): Partial<ShortText> {
  const out: Partial<ShortText> = {};
  for (const k of RICH_TEXT_KEYS) if (a[k] !== undefined) (out as Record<string, unknown>)[k] = structuredClone(a[k]);
  return out;
}
