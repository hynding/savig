import type { TimeMarker } from './notes';
export type EasingName = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

export interface CubicBezierEasing {
  readonly type: 'cubicBezier';
  readonly p1: number;
  readonly p2: number;
  readonly p3: number;
  readonly p4: number;
}

export type Easing = EasingName | CubicBezierEasing;

export type ColorProperty = 'fill' | 'stroke';

/** Blend modes (spec 2026-11-15-blend-modes): how an object's pixels combine with what is drawn
 *  beneath it — CSS/SVG `mix-blend-mode`. 'normal' is never stored (absent = normal). */
export type BlendMode =
  | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn'
  | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';

export interface ColorKeyframe {
  /** Seconds from the start of the timeline. */
  time: number;
  /** Hex color ('#rgb' / '#rrggbb'), or 'none'. */
  value: string;
  easing: Easing;
}

export type RotationMode = 'shortest' | 'raw';

export type GeometryProperty =
  | 'width'
  | 'height'
  | 'cornerRadius'
  | 'radiusX'
  | 'radiusY';

export type AnimatableProperty =
  | 'x'
  | 'y'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'opacity'
  | 'skewX'
  | 'skewY'
  | 'rotationX'
  | 'rotationY'
  | GeometryProperty
  | PrimitiveProperty
  | 'textPathOffset';

/** Parametric-primitive params (slice: animatable primitives). Keyframes live in the generic
 *  obj.tracks; sampling regenerates the path from the asset's PrimitiveSpec per frame. */
export type PrimitiveProperty = 'sides' | 'starPoints' | 'innerRatio' | 'primitiveRotation';

export type ResolvedGeometry = Partial<Record<GeometryProperty, number>>;

export interface Keyframe {
  /** Seconds from the start of the timeline. */
  time: number;
  value: number;
  easing: Easing;
  /** Only meaningful on the `rotation` track. Defaults to "shortest" when omitted. */
  rotationMode?: RotationMode;
}

export interface Transform2D {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  /** Horizontal skew in degrees (Flash Free Transform skew), applied about the anchor after
   *  rotation and before scale. Absent = 0 (older projects; keeps documents byte-stable). */
  skewX?: number;
  /** Vertical skew in degrees. Absent = 0. */
  skewY?: number;
  /** 3D rotation (spec 2026-11-18-3d-rotation): degrees about the object's own horizontal axis
   *  (tips the top away) and vertical axis (turns it like a door), drawn as an orthographic
   *  projection about the anchor, after scale and before skew. Absent = 0 (byte-stable). */
  rotationX?: number;
  rotationY?: number;
}

export type AnchorMode = 'absolute' | 'fraction';

/** Per-instance internal-timeline remap (slice 47c). */
export interface SymbolTiming {
  /** Seconds on the PARENT timeline before this instance's internal clock starts (>= 0). */
  startOffset: number;
  /** true = loop the symbol's internal timeline; false = play once and hold the last frame. */
  loop: boolean;
  /** When looping, bounce (play forward then backward) instead of wrapping. Absent/false = wrap. (47c) */
  pingPong?: boolean;
  /** When looping, play this many full cycles then hold the final frame. Absent / 0 = loop forever.
   *  One cycle = the timeline once (wrap) or there-and-back (ping-pong). (47c) */
  playCount?: number;
  /** Seconds to advance this instance's internal clock at the start, so clones of one symbol desync.
   *  Added to the elapsed internal time before looping/clamping. Absent / 0 = start at frame 0. (47c) */
  phase?: number;
  /** Internal-clock speed multiplier (1 = real-time; must be > 0). */
  speed: number;
}

export type TrimProperty = 'start' | 'end' | 'offset';

/** Per-frame resolved trim values (sampled; 0..1 of path length). */
export interface TrimValues {
  start: number;
  end: number;
  offset: number;
}

/** Trim path (stroke draw-on window, 0..1 of path length). Absent = untrimmed
 *  (byte-identical render). Stroke-only; mutually exclusive with
 *  style.strokeDasharray — dash wins at render, the UI gates both ways. */
export interface TrimPath extends TrimValues {
  startTrack?: Keyframe[];
  endTrack?: Keyframe[];
  offsetTrack?: Keyframe[];
}

/** Repeater (art-tools #3): N transformed, time-staggered copies of a plain leaf object.
 *  Static in v1 (the runtime never creates DOM nodes per frame, so count cannot animate).
 *  Absent = single copy (byte-identical render). rotate in degrees; copy k gets
 *  translate(k·dx, k·dy) rotate(k·rotate) scale(scale^k) and plays k·stagger seconds late. */
export interface RepeatSpec {
  count: number;
  dx: number;
  dy: number;
  rotate: number;
  scale: number;
  stagger: number;
}

/** One keyframe of a frame-by-frame layer (spec 2026-11-07). Its drawing is the set of the
 *  layer's direct children whose `frameKeyId` names this key; a key nobody references is a
 *  BLANK keyframe. */
export interface FrameKey {
  id: string;
  /** Seconds, scene/symbol-local (same clock as every other track). Frame-snapped at authoring. */
  time: number;
  /** Optional frame label (Flash "frame label"). */
  label?: string;
  /** Shape tween from this key's drawing to the NEXT key's drawing (spec 2026-11-13-shape-tween).
   *  The morph itself is baked into the drawings' shape/colour/opacity tracks; this marker lets
   *  the editor show, re-bake and remove it. Absent = the drawing holds (parity). */
  tween?: ShapeTween;
}

/** A frame key's shape-tween marker. `created` lists objects the tween added to the key for
 *  next-key drawings that had no partner (Remove deletes them). */
export interface ShapeTween {
  kind: 'shape';
  easing?: Easing;
  created?: string[];
  /** Shape hints (spec 2026-11-14-shape-hints): correspondence points, in the layer's local
   *  space. Absent/empty = automatic pairing. */
  hints?: ShapeHint[];
}

/** One shape hint: the spot `a` on the start drawing's outline morphs to the spot `b` on the end
 *  drawing's outline (each snaps to the nearest point of its outline). Layer-local coordinates. */
export interface ShapeHint {
  a: PathPoint;
  b: PathPoint;
}

/** A frame-by-frame layer's keyframes, carried by an `isGroup` container. Key i is exposed on
 *  [keys[i].time, keys[i+1].time); the last key on [time, end). Nothing shows before the first
 *  key or from `end` on. Exposure is DERIVED from the sorted keys, so spans never overlap. */
export interface FrameLayer {
  /** Sorted by time, unique, never empty (validate enforces). */
  keys: FrameKey[];
  /** Exclusive end (seconds) of the LAST key's exposure; > last key time. */
  end: number;
}

/** A bone's rest geometry and joint limits (spec 2026-11-13-bone-tool). The rest tip is
 *  anchor + length·(cos, sin)(angle) in the bone's local space. */
export interface BoneSpec {
  /** Rest length (> 0). */
  length: number;
  /** Rest direction in degrees (0 = +x, clockwise-positive like rotation). */
  angle: number;
  /** Joint limits on the bone's rotation (degrees), applied by IK and pose drags. */
  min?: number;
  max?: number;
  /** IK never rotates a pinned bone (or anything above it). */
  pinned?: boolean;
  /** Spring (spec 2026-11-14-bone-springs): follow-through on top of the keyed rotation. */
  spring?: BoneSpring;
}

/** Flash-style bone spring. `strength` 1–100 (0 = off) sets how quickly the bone returns to its
 *  keyed angle; `damping` 0–100 how fast the wobble dies. `baked` is DERIVED data — the simulated
 *  rotation offset (degrees) per frame from time 0 at `fps`, added to the keyed rotation when
 *  sampling — re-simulated by the editor/builders whenever the armature's motion changes. */
export interface BoneSpring {
  strength: number;
  damping: number;
  baked?: { fps: number; offsets: number[] };
}

/** Filter kinds (spec 2026-11-13-filters; bevel and the gradient filters: roadmap 17, spec
 *  2026-12-15-bevel-gradient-filters; colorTransform: roadmap 18, spec 2026-12-16-fla-import). */
export type FilterKind = 'blur' | 'dropShadow' | 'glow' | 'adjustColor' | 'bevel' | 'gradientGlow' | 'gradientBevel' | 'colorTransform';

/** One entry of an object's filter stack. `params` holds static numeric values (missing ones take
 *  FILTER_DEFAULTS); `color` applies to dropShadow/glow; `enabled: false` skips the filter. */
export interface ObjectFilter {
  id: string;
  kind: FilterKind;
  params: Record<string, number>;
  color?: string;
  /** Bevel only: the shadow color (`color` is the highlight). Absent = black. */
  shadowColor?: string;
  /** Gradient glow / gradient bevel: the color ramp. Glow maps glow strength 0..1 along it (0 =
   *  the faint outer edge); bevel maps shadow (0) .. flat (0.5) .. highlight (1). Absent = the
   *  kind's default ramp. */
  ramp?: GradientStop[];
  enabled?: boolean;
}

/** Property modifiers (spec 2026-11-16-property-modifiers). `cycle` repeats the keyed span after
 *  the last key; `pingpong` plays it back and forth. */
export type LoopMode = 'cycle' | 'pingpong';

/** Smooth, deterministic random motion added to a property: up to `amplitude` (property units)
 *  either side, changing direction about `frequency` times a second. `seed` picks the pattern. */
export interface Wiggle {
  amplitude: number;
  frequency: number;
  seed?: number;
}

/** Procedural motion on one numeric property, with no hand-placed keys. */
export interface PropertyModifier {
  wiggle?: Wiggle;
  loop?: LoopMode;
}

/** Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers). A driver computes a numeric
 *  property from a data-table column or an audio clip's loudness and BAKES the result into the
 *  property's own keyframe track, so every renderer, export and older build of the same format
 *  major plays it with no further work. Re-baked whenever the driver, its data table or the fps
 *  changes (and when an edit touches the driven track, which therefore can't be hand-keyed). */
export interface PropertyDriver {
  source: DriverSource;
  /** value = offset + scale × source. Defaults 1 and 0. */
  scale?: number;
  offset?: number;
  /** Moving-average window in seconds over the source (0 / absent = none). */
  smoothing?: number;
  /** 'replace' (default): the property IS the driven value. 'add': the driven value is added to
   *  the property's own animation, kept in `under`. */
  mode?: 'replace' | 'add';
  /** 'add' only: the property's own keys from before it was driven (empty = its static value).
   *  Unbinding restores them. */
  under?: Keyframe[];
}

export type DriverSource = DataDriverSource | AudioDriverSource;

/** A column of a data table. Without `timeColumn`, row i lands at `start + i × every` seconds;
 *  with it, at that column's value (seconds). Rows between interpolate with `easing`; rows whose
 *  cell is not a number are skipped. */
export interface DataDriverSource {
  kind: 'data';
  assetId: string;
  column: string;
  timeColumn?: string;
  /** Seconds per row (default one frame). */
  every?: number;
  /** Time of the first row in seconds (default 0). */
  start?: number;
  /** Easing between rows (default linear). */
  easing?: EasingName;
}

/** An audio clip's loudness (0..1), measured when the driver was bound: `levels[i]` at
 *  `start + i / fps` seconds. Carried on the driver so it re-bakes without decoding audio. */
export interface AudioDriverSource {
  kind: 'audio';
  /** The audio asset it was measured from (information only: a re-measure reads it again). */
  assetId?: string;
  start: number;
  fps: number;
  levels: number[];
}

/** A data table (CSV, TSV or JSON) in the Library (roadmap 16): named columns of cells. Numbers
 *  are stored as numbers; empty cells as null. Drivers read columns from it. */
export interface DataAsset {
  id: string;
  kind: 'data';
  name: string;
  /** Library folder holding this item (roadmap 11). Absent = library root. */
  folderId?: string;
  columns: string[];
  rows: (number | string | null)[][];
  /** The file it was imported from (for Re-import). */
  fileName?: string;
}

/** Numeric channels outside `tracks` that take modifiers (spec 2026-11-16-modifiers-everywhere):
 *  the trim window and motion-path progress. Wiggle and loop both apply. */
export type ModifierChannel = 'trimStart' | 'trimEnd' | 'trimOffset' | 'motionProgress';
/** Non-numeric keyed tracks that take a LOOP only (no wiggle): fill/stroke color, fill/stroke
 *  gradient and the shape morph. */
export type LoopOnlyTarget = 'fill' | 'stroke' | 'fillGradient' | 'strokeGradient' | 'shape';
/** A filter param: `filter:${filterId}.${param}` (the `filterTracks` key, prefixed). */
export type FilterModifierKey = `filter:${string}`;
/** Everything an object modifier can target. */
export type ModifierTarget = AnimatableProperty | ModifierChannel | LoopOnlyTarget | FilterModifierKey;

/** Per-character text animation (spec 2026-11-16-text-animator). A TEXT object's letters (or
 *  words) animate one after another: each unit eases between `from` and its rest pose (opacity 1,
 *  no offset, no rotation) over `duration`, starting `stagger` seconds after the previous unit. */
export interface TextAnimator {
  by: 'char' | 'word';
  /** When the first unit starts (seconds). */
  start: number;
  /** Delay between consecutive units (seconds, >= 0). */
  stagger: number;
  /** How long each unit takes (seconds, >= 0; 0 = snaps, a typewriter). */
  duration: number;
  /** Per-unit easing (default easeOut). */
  easing?: EasingName;
  /** Which unit goes first (default forward). `random` uses `seed`. */
  order?: 'forward' | 'reverse' | 'center' | 'random';
  seed?: number;
  /** 'in' (default) animates from `from` to rest; 'out' from rest to `from`. */
  direction?: 'in' | 'out';
  /** The pose a unit animates from (in) or to (out). Missing fields = rest. */
  from: { opacity?: number; dx?: number; dy?: number; rotation?: number };
}

export interface SceneObject {
  id: string;
  name: string;
  assetId: string;
  zOrder: number;
  parentId?: string;
  /** Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design): the id of another
   *  object in the same objects list whose whole transform (its own plus every group or parent it
   *  sits in) this object follows, without being regrouped. The object's own transform is then
   *  read in that parent's space. Honoured only when the object has no `parentId`; a missing
   *  target, itself, or a loop is ignored. Opacity, visibility and lock are not inherited.
   *  Absent = follows nothing (parity). */
  followId?: string;
  /** True for a group CONTAINER object (slice 45): no asset, its own STATIC transform;
   *  children reference it via `parentId`. Skipped by shape rendering — its transform
   *  composes onto its children at compute time (a group has no DOM node). */
  isGroup?: boolean;
  /** When true, the object is not rendered on the Stage or in the export. */
  hidden?: boolean;
  /** When true, the object is non-interactive on the Stage (editor-only; still renders/exports). */
  locked?: boolean;
  /** Guide (Flash guide layer, spec 2026-11-15-bitmap-import): shown and editable in the editor but
   *  never drawn in any export (SVG/HTML/CSS/raster/GIF/video) or preview. On a group container the
   *  whole subtree is a guide. A guide never acts as a mask. Absent = ordinary object (parity). */
  guide?: boolean;
  /** Blend mode (spec 2026-11-15-blend-modes), static. On a group the whole subtree is composited
   *  first and then blended as one. Absent = normal (parity). */
  blendMode?: BlendMode;
  /** Camera depth (roadmap 16, spec 2026-12-14-camera-depth), static, in artboard px: behind (+) or
   *  in front of (−) the camera's focal plane, so camera moves parallax it. Applies to the object
   *  and its descendants in the root or a scene timeline (ignored inside symbols); a descendant's
   *  own value wins. Absent = the focal plane (parity). */
  depth?: number;
  /** Attach to camera (roadmap 16): the object and its descendants ignore the camera and stay put
   *  on the artboard (a HUD). Wins over `depth` on the same object. Absent = follows the camera. */
  attachToCamera?: true;
  /** Accessibility for published HTML (roadmap 19, spec 2026-12-16-accessible-html-design): what
   *  screen readers announce and where keyboard focus goes. Never drawn. Absent = buttons get a
   *  fallback name and tab order, everything else is left alone (parity). */
  a11y?: ObjectAccessibility;
  /** Free-text notes and short tags (roadmap 15 slice 7): authoring metadata for people and
   *  agents, never drawn and left out of exports. Absent = none (parity). */
  notes?: string;
  tags?: string[];
  anchorX: number;
  anchorY: number;
  /** Static values used for a property when it has no keyframes. */
  base: Transform2D;
  tracks: Partial<Record<AnimatableProperty, Keyframe[]>>;
  /** Static geometry values for vector objects when a geometry property has no keyframes. */
  shapeBase?: ResolvedGeometry;
  /** Present iff this path object is being morphed. The asset's `path` is the
   *  static base, used only when this is absent/empty. */
  shapeTrack?: ShapeKeyframe[];
  /** When present, this object is a LIVE boolean node: its rendered path is computed every
   *  frame by clipping `operandIds` (root-scene object ids) with `op`. The object's VectorAsset
   *  supplies paint only; its `path` is an unused fallback. (Animated-boolean slice 1.) */
  boolean?: { op: BoolOp; operandIds: string[] };
  /** Per-property animated colors for vector objects. Absent property -> the asset's
   *  static VectorStyle color stands. */
  colorTracks?: Partial<Record<ColorProperty, ColorKeyframe[]>>;
  /** Per-property animated gradients for vector objects. Absent property -> the
   *  asset's static VectorStyle gradient (or solid paint) stands. A non-empty
   *  track governs that property's paint over time. */
  gradientTracks?: Partial<Record<ColorProperty, GradientKeyframe[]>>;
  /** Animated stroke-dashoffset (pathLength-normalized). A non-empty track
   *  overrides the static VectorStyle.strokeDashoffset (self-drawing effect). */
  dashOffsetTrack?: Keyframe[];
  /** Trim path window (see TrimPath). Absent = untrimmed. */
  trim?: TrimPath;
  /** Repeater (art-tools #3): N transformed, time-staggered copies of this leaf object. Only
   *  meaningful on a plain leaf (not a group container or symbol instance — see RepeatSpec).
   *  Absent = single copy (byte-identical render). */
  repeat?: RepeatSpec;
  /** When present with a non-empty progress track, the object follows this guide:
   *  x/y come from the path (overriding the x/y tracks), rotation from the tangent
   *  when orient is true. Absent -> ordinary transform. */
  motionPath?: MotionPath;
  /** Text-on-path binding (text-on-path #1): when present, this TEXT object renders along
   *  `pathObjectId`'s live world-space geometry via `<textPath>` instead of its own base/tracks
   *  transform (motionPath override precedent). `startOffset` is the static base (pathLength-
   *  normalized, 0..1 nominal but NOT clamped/wrapped); a non-empty `tracks.textPathOffset`
   *  overrides it (track-wins, mirrors every other base/track pair). Resolved by
   *  `resolveTextPath` at the project-scope seam — absent = today's plain `<text>`, byte-identical. */
  textPath?: { pathObjectId: string; startOffset: number };
  /**
   * How anchorX/anchorY are interpreted. 'absolute' (default) = user units, as for
   * imported SVGs. 'fraction' = 0..1 of the shape bbox, resolved per-frame so the
   * pivot stays centered while geometry animates. Vector objects use 'fraction'.
   */
  anchorMode?: AnchorMode;
  /** Per-instance internal-timeline remap (slice 47c). ABSENT = identity (lockstep with the parent
   *  timeline — the 47a behaviour, so existing projects and the parity test are byte-unchanged).
   *  Only consulted when the object is a symbol instance. */
  symbolTime?: SymbolTiming;
  /** Per-instance TIME-REMAP track (47c keyframed). When present & non-empty it DRIVES the
   *  instance's internal clock: at parent time t the internal sample time = interpolate(track, t).
   *  `time` = parent-local seconds; `value` = internal-clock seconds. SUPERSEDES the constant
   *  symbolTime remap when non-empty. Absent/empty = unchanged (parity). */
  symbolTimeTrack?: Keyframe[];
  /** Per-instance tint overlay (slice 47f). When present, all of the instance's rendered content
   *  is tinted with `color` at the given `amount` (0..1, where 0 = no tint and 1 = full multiply).
   *  Absent = no tint (parity). Only meaningful when the object is a symbol instance. */
  tint?: { color: string; amount: number };
  /** When true, the instance's internal clock is forced to 0 (first frame) regardless of the
   *  parent playhead or any symbolTime/symbolTimeTrack remap (slice 47f). Absent/false = animate
   *  normally (parity). Only meaningful for symbol instances. */
  freezeFirstFrame?: boolean;
  /** Frame-by-frame layer keys (spec 2026-11-07). Only meaningful on an `isGroup` container,
   *  which it turns into a frame layer. Absent = ordinary group (parity). */
  frames?: FrameLayer;
  /** The frame-layer key this object belongs to. Only meaningful on a DIRECT child of a frame
   *  layer; absent or dangling = always exposed (graceful degradation; validate warns). */
  frameKeyId?: string;
  /** Mask layer (spec 2026-11-13): this object is a MASK. It is never drawn; its rendered area
   *  (alpha) reveals every object whose `maskedBy` names it. A leaf, a group (its whole subtree is
   *  mask content) or a symbol instance. Absent = ordinary object (parity). */
  isMask?: boolean;
  /** Id of an `isMask` object in the SAME object list (root, a Scene, or a symbol's objects) that
   *  masks this object — for a group container, its whole subtree. Dangling / not-a-mask / hidden
   *  mask = rendered unmasked (graceful; validate warns). Absent = unmasked (parity). */
  maskedBy?: string;
  /** Mask modes (spec 2026-11-14-mask-modes), on an `isMask` object: 'luminance' = the mask's
   *  BRIGHTNESS reveals (white shows, black hides). Absent = alpha (area). */
  maskType?: 'luminance';
  /** Inverted mask: what the mask covers is HIDDEN and everything else shows. */
  maskInvert?: boolean;
  /** Filters (spec 2026-11-13-filters): applied in order, each feeding the next, in STAGE space
   *  around the object's rendered output (a group/instance: its whole content). Absent/empty =
   *  unfiltered (parity). */
  filters?: ObjectFilter[];
  /** Animated filter params, keyed `${filterId}.${param}`. A non-empty track wins over the
   *  filter's static `params[param]`. */
  filterTracks?: Record<string, Keyframe[]>;
  /** Bone (spec 2026-11-13-bone-tool): only on an `isGroup` container, which it turns into a bone.
   *  The joint is the group's anchor; children (drawings, child bones) move with it; its rotation
   *  track is the pose. Absent = ordinary group (parity). */
  bone?: BoneSpec;
  /** Bone skinning (spec 2026-11-14-bone-skinning): only on a PATH vector object, which the listed
   *  bones then bend (linear blend skinning). Absent = ordinary drawing (parity). */
  skin?: SkinSpec;
  /** Asset Warp (roadmap 18, spec 2026-12-16-asset-warp-design): pins on a path drawing that bend
   *  it as they move (rigid moving-least-squares). Absent = no warp (parity). */
  pinWarp?: PinWarp;
  /** Property modifiers (specs 2026-11-16-property-modifiers, 2026-11-16-modifiers-everywhere):
   *  wiggle and loop / ping-pong per animatable channel (see `ModifierTarget`), applied by the
   *  samplers (`sampleObject`, `sampleFilters`) so every renderer and export plays them. Absent =
   *  none (parity). */
  modifiers?: Partial<Record<ModifierTarget, PropertyModifier>>;
  /** Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers), per numeric property; each
   *  is baked into `tracks[prop]`. Absent = none (parity). */
  drivers?: Partial<Record<AnimatableProperty, PropertyDriver>>;
  /** Per-character text animation (spec 2026-11-16-text-animator), only on a TEXT object.
   *  Absent = the text draws as one run (parity). */
  textAnimator?: TextAnimator;
  /** Pointer-event behaviors (M9 interactivity/scripting). Fired via the interactive session's
   *  `firePointer`/`pointerAt` chain resolution (see `resolveAuthoredChain`/`InteractiveSession`
   *  in `script/session.ts`). Absent/empty = no interactivity, parity. */
  behaviors?: Behavior[];
  /** Button states (spec 2026-11-19-button-symbols): only meaningful on an object directly inside
   *  a `button` symbol (or a group there, covering its subtree). The states it shows in; with
   *  `hit` it also enlarges the clickable area, drawn invisibly when its state is not showing.
   *  Absent = Up, Over and Down (`DEFAULT_BUTTON_STATES` in button.ts). */
  buttonStates?: ButtonState[];
}

export interface SvgAsset {
  id: string;
  kind: 'svg';
  name: string;
  /** Library folder holding this item (roadmap 11). Absent = library root. */
  folderId?: string;
  /** id-namespaced, sanitized SVG markup. */
  normalizedContent: string;
  viewBox: string;
  width: number;
  height: number;
}

export interface AudioAsset {
  id: string;
  kind: 'audio';
  name: string;
  /** Library folder holding this item (roadmap 11). Absent = library root. */
  folderId?: string;
  mimeType: string;
  /** Source length in seconds, stamped at import time by decoding. Absent on legacy assets. */
  duration?: number;
}

/** A text asset (M5 slice 9): a `SceneObject` referencing it renders as an SVG `<text>`. Positioned
 *  by the object's base transform (text-before-edge baseline, so base.y is the top); animates via
 *  the generic transform/opacity tracks (content/style are static in v1). */
export interface TextAsset {
  id: string;
  kind: 'text';
  name: string;
  content: string;
  fontSize: number;
  fontFamily?: string;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  textAnchor?: 'start' | 'middle' | 'end';
  /** Global swatch links (roadmap 12), as on `VectorStyle`. */
  fillSwatch?: string;
  strokeSwatch?: string;
  // Rich text (roadmap 17, spec 2026-12-15-rich-text-design). Every field is optional; a text
  // with none of them (and no newline in `content`) renders exactly as before.
  /** Wrap width in px. Absent = no wrapping (each paragraph is one line). */
  width?: number;
  /** Paragraph alignment. Absent = from `textAnchor` (start/middle/end). `justify` needs `width`. */
  align?: TextAlign;
  /** Line height as a multiple of the line's largest font size (default 1.2). */
  lineHeight?: number;
  /** Extra space after each paragraph, px. */
  paragraphSpacing?: number;
  /** Block-wide style (style ranges override per character). */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Extra space between letters, px. */
  letterSpacing?: number;
  /** Per-character style overrides over code-point ranges of `content`; later ranges win. */
  styles?: TextStyleRange[];
  /** Baked soft line breaks: code-point offsets where a wrapped line starts. Measured with real
   *  fonts by the editor / agent tools so every renderer breaks lines in the same places; absent
   *  = computed from estimated glyph widths. Ignored without `width`. */
  breaks?: number[];
  /** Dynamic or input text field (roadmap 17 slice 3). Absent = static text. */
  field?: TextField;
}

/** A text field (Flash's dynamic / input text). A dynamic field's content is a template: each
 *  `{name}` shows the SavigScript variable `name`. An input field is typed into by the viewer in
 *  the player and the editor's preview, and keeps its text in `variable` (initially `content`).
 *  Static exports show the initial text. */
export interface TextField {
  kind: 'dynamic' | 'input';
  /** Input fields: the variable the typed text goes to. */
  variable?: string;
  /** Input fields: the most characters the viewer may type. */
  maxChars?: number;
  /** Input fields: the characters the viewer may type, as a character-class body (`0-9`, `a-zA-Z `). */
  restrict?: string;
}

export type TextAlign = 'left' | 'center' | 'right' | 'justify';

/** Style overrides for one run of characters in a text (roadmap 17 rich text). */
export interface TextSpanStyle {
  fontSize?: number;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fill?: string;
  letterSpacing?: number;
}

/** A style override over code points [start, end) of the content. */
export interface TextStyleRange extends TextSpanStyle {
  start: number;
  end: number;
}

/** A bitmap image asset (spec 2026-11-15-bitmap-import): a `SceneObject` referencing it renders the
 *  picture in a `width` x `height` box at its local origin, positioned/animated like an imported
 *  SVG (absolute anchor, generic transform/opacity tracks). The pixels travel INLINE as a base64
 *  `data:` URL so every surface (editor, SVG/HTML export, raster, MCP) renders it with no binary
 *  plumbing. Only PNG / JPEG / GIF / WebP are accepted (sanitizeImages enforces it on load). */
export interface ImageAsset {
  id: string;
  kind: 'image';
  name: string;
  /** Library folder holding this item (roadmap 11). Absent = library root. */
  folderId?: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  /** `data:<mimeType>;base64,<payload>`. */
  dataUrl: string;
  /** Intrinsic (natural) pixel size; the object's local box. */
  width: number;
  height: number;
  /** Bitmap smoothing (roadmap 17 library): `false` draws enlarged pixels sharp (nearest
   *  neighbour, for pixel art). Absent = smoothed, as before (parity). */
  smoothing?: false;
}

export type VectorShapeType = 'rect' | 'ellipse' | 'path';

/** Boolean path operation. Defined here (not in geom/boolean) so `SceneObject.boolean` can
 *  reference it without a types↔boolean import cycle. */
export type BoolOp = 'union' | 'subtract' | 'intersect' | 'exclude';

export interface PathPoint {
  x: number;
  y: number;
}

/**
 * A path node: an anchor plus optional bezier control handles, each stored as an
 * OFFSET relative to the anchor. Absent in/out = a corner (no handle on that side).
 * A node is "smooth" when in and out are mirrored (in == -out).
 */
/** A 2D affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Mat2D = [number, number, number, number, number, number];

/** Bone skinning (spec 2026-11-14-bone-skinning). `binds[i]` maps path-local coordinates to bone
 *  `bones[i]`'s local space at bind time; `weights[n][i]` is node n's weight for that bone (each
 *  row sums to 1; a node's handles share its weights). */
/** One Asset Warp pin: where it sits on the drawing at rest and where it is now (`at`, or keyed
 *  by `xTrack` / `yTrack`), all in the drawing's local path coordinates. */
export interface WarpPin {
  id: string;
  rest: PathPoint;
  at: PathPoint;
  xTrack?: Keyframe[];
  yTrack?: Keyframe[];
}

export interface PinWarp {
  pins: WarpPin[];
}

export interface SkinSpec {
  bones: string[];
  binds: Mat2D[];
  weights: number[][];
}

export interface PathNode {
  anchor: PathPoint;
  in?: PathPoint;
  out?: PathPoint;
}

export interface PathData {
  nodes: PathNode[];
  closed: boolean;
}

/** How a shape-keyframe transition reconciles differing node sets: index-pad
 *  ('corresponded', default) or arc-length cross-shape morph ('resampled'). */
export type MorphMode = 'corresponded' | 'resampled';

/**
 * One shape keyframe: a full PathData snapshot at a time, with easing into the
 * NEXT keyframe. Adjacent keyframes MAY differ in node count (reconciled by
 * `reconcile` in samplePath — index-pad by default, arc-length when morph ===
 * 'resampled'). Easing is per-keyframe (not per-node) and defaults to 'linear'.
 */
export interface ShapeKeyframe {
  time: number;
  path: PathData;
  easing: Easing;
  /** Reconciliation for the transition INTO the next keyframe. Absent = 'corresponded'
   *  (index-pad, today's behavior). 'resampled' = arc-length cross-shape morph. */
  morph?: MorphMode;
  /** Per-node easing into the next keyframe, sparse and aligned 1:1 with path.nodes.
   *  Corresponded mode only; a hole/undefined/null falls back to the keyframe `easing`. */
  nodeEasings?: Easing[];
  /** Explicit a-index → b-index node map for the transition INTO the next keyframe.
   *  Corresponded mode only; absent = identity (index-pad). Editor keeps it
   *  cyclic-order-preserving; engine guards only length/range. */
  correspondence?: number[];
}

/**
 * A motion path: the object follows `path` over the timeline, paced by `progress`
 * (a normalized 0..1 arc-length position with per-keyframe easing). Guide coordinates
 * are stage-space (same as base.x/base.y). `orient` rotates the object to the path
 * tangent. Optional on SceneObject; absent or empty `progress` = no follow.
 */
export interface MotionPath {
  path: PathData;
  orient: boolean;
  progress: Keyframe[];
}

export interface GradientStop {
  /** 0..1 position along the gradient. */
  offset: number;
  /** Hex color ('#rgb' / '#rrggbb'). */
  color: string;
  /** 0..1; omitted = 1 (fully opaque). */
  opacity?: number;
}

export interface LinearGradient {
  type: 'linear';
  /** Endpoints in objectBoundingBox units (0..1). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: GradientStop[];
}

export interface RadialGradient {
  type: 'radial';
  /** Center + radius in objectBoundingBox units (0..1). */
  cx: number;
  cy: number;
  r: number;
  /** Optional focal point (defaults to center). */
  fx?: number;
  fy?: number;
  stops: GradientStop[];
}

export type Gradient = LinearGradient | RadialGradient;

export interface GradientKeyframe {
  /** Seconds from the start of the timeline. */
  time: number;
  /** A full gradient snapshot (linear or radial) at this keyframe. */
  gradient: Gradient;
  /** Governs the outbound transition from this keyframe (like ColorKeyframe). */
  easing: Easing;
}

export interface VectorStyle {
  /** CSS color, or the literal 'none'. */
  fill: string;
  /** CSS color, or the literal 'none'. */
  stroke: string;
  strokeWidth: number;
  /** Optional; render default 'butt'. */
  strokeLinecap?: 'butt' | 'round' | 'square';
  /** Optional; render default 'miter'. */
  strokeLinejoin?: 'miter' | 'round' | 'bevel';
  /** When present, fill is painted with this gradient (overrides `fill` + any fill color track). */
  fillGradient?: Gradient;
  /** When present, stroke is painted with this gradient (overrides `stroke` + any stroke color track). */
  strokeGradient?: Gradient;
  /** Bitmap fill (roadmap 18): the fill tiles a library picture. Wins over `fill`, `fillGradient`
   *  and any fill color/gradient track. Absent = painted as before (parity). */
  fillBitmap?: BitmapFill;
  /** Dash pattern in pathLength-normalized units (0..1). Absent = solid stroke. */
  strokeDasharray?: number[];
  /** Static dash phase in pathLength-normalized units. Absent = 0. */
  strokeDashoffset?: number;
  /** Variable-width stroke (spec 2026-11-18-variable-width), path shapes only: stations along
   *  the stroke scaling strokeWidth, sorted by t. Present = the stroke draws as a filled outline
   *  (see geom/widthStroke.ts) and dashes/trim do not apply. Absent = uniform width. */
  widthProfile?: WidthStop[];
  /** Stroke scale mode (roadmap 19, spec 2026-12-16-stroke-scale-design): how the stroke's
   *  thickness follows the object's scale — 'none' keeps it, 'horizontal' / 'vertical' follow one
   *  axis, 'hairline' is always 1 Stage pixel. Absent = normal, scales with the object (parity).
   *  A variable-width stroke (`widthProfile`) ignores it. */
  strokeScale?: 'none' | 'horizontal' | 'vertical' | 'hairline';
  /** Art / pattern brush (roadmap 20, spec 2026-12-17-art-pattern-brushes-design), path shapes
   *  only: the stroke draws library drawing `assetId` bent along the path instead of a line.
   *  Absent = a plain stroke (parity). A missing drawing falls back to the plain stroke. */
  strokeBrush?: StrokeBrush;
  /** Global swatch link (roadmap 12): the id of the project swatch this fill was painted from.
   *  The link is LIVE only while `fill` still equals that swatch's color; editing a global swatch
   *  recolors every live link. Editor/agent bookkeeping only, never rendered. */
  fillSwatch?: string;
  /** Global swatch link for `stroke` (see `fillSwatch`). */
  strokeSwatch?: string;
}

/** A bitmap fill (roadmap 18, spec 2026-12-16-bitmap-fills-design): `imageId`'s picture repeated
 *  across the shape in its local space, one tile per natural-size picture, moved by `x`/`y`,
 *  turned by `rotation` (degrees) and sized by `scale` (absent = 0, 0, 0 and 1). */
export interface BitmapFill {
  imageId: string;
  x?: number;
  y?: number;
  rotation?: number;
  scale?: number;
}

/** An art or pattern brush on a stroke (roadmap 20). 'art' stretches one copy of the drawing
 *  over the whole path; 'pattern' repeats copies end to end, `spacing` px apart, each stretched
 *  a little so whole copies fit. `scale` sizes the drawing (default 1, its own size); `flip`
 *  mirrors it across the path. The drawing keeps its own colours. */
export interface StrokeBrush {
  assetId: string;
  mode: 'art' | 'pattern';
  scale?: number;
  spacing?: number;
  flip?: boolean;
}

/** One station of a variable-width stroke: `t` is the arc-length fraction 0..1 along the path,
 *  `w` multiplies strokeWidth there (0..MAX_WIDTH_SCALE). */
export interface WidthStop {
  t: number;
  w: number;
}

/** Editable parameters of a stamped polygon/star (slice 35). Lives on the vector
 *  asset; present until the path is node-edited (which detaches it). cx/cy/radius/
 *  rotation are in the asset's normalized LOCAL frame so a re-edit keeps the centre. */
export interface PrimitiveSpec {
  kind: 'polygon' | 'star';
  cx: number;
  cy: number;
  radius: number;
  rotation: number;
  sides?: number; // polygon (>=3)
  points?: number; // star (>=2)
  innerRatio?: number; // star (0..1)
  cornerRadius: number; // >=0
}

export interface VectorAsset {
  id: string; // uuid — mutable content, NOT a content hash
  kind: 'vector';
  name: string;
  shapeType: VectorShapeType;
  style: VectorStyle;
  /** Present iff shapeType === 'path'. Static this slice (node positions do not keyframe). */
  path?: PathData;
  /** Extra closed rings rendered together with `path` using fill-rule:evenodd —
   *  boolean-op results with holes/disjoint pieces (slice 46). Render/export/
   *  transform-only in v1: node-editing and morph operate on the primary `path`. */
  compoundRings?: PathData[];
  /** Present iff this path was stamped as a polygon/star and not yet node-edited (slice 35). */
  primitive?: PrimitiveSpec;
}

/** A reusable, self-contained animated scene (Flash "MovieClip"). Instanced by ordinary
 *  SceneObjects whose `assetId` points here — exactly as an SVG-asset object points at an
 *  SvgAsset. Editing this definition propagates to every instance (they share it). The
 *  instance-composition engine (`flattenInstances`) expands an instance into this scene's
 *  objects at compute time, composing the instance transform + opacity (slice 47a). */
export interface SymbolAsset {
  id: string; // uuid
  kind: 'symbol';
  name: string;
  /** Library folder holding this item (roadmap 11). Absent = library root. */
  folderId?: string;
  /** The symbol's own scene graph. Reuses SceneObject + the timeline machinery; `parentId`
   *  references resolve WITHIN this list (groups inside a symbol work unchanged). */
  objects: SceneObject[];
  /** Intrinsic content size (library thumbnail / future clip). Not a hard clip in 47a. */
  width: number;
  height: number;
  /** The symbol's manual timeline-length override (seconds). 0 = AUTO: the effective duration is the
   *  intrinsic `objectsMaxKeyframeTime(objects)`. > 0 = the symbol's effective loop/clip length, used
   *  by `symbolEffectiveDuration` in the flattenInstances time remap (47c manual-override). */
  duration: number;
  /** When true, every instance of this symbol clips its rendered content to the
   *  [0, width] × [0, height] box in the symbol's local coordinate space (slice 47e).
   *  Absent / false = no clip (current behaviour, byte-identical parity). */
  clip?: boolean;
  /** Button symbol (spec 2026-11-19-button-symbols): instances switch between the Up, Over and
   *  Down states as the pointer hovers and presses them in interactive players (editor preview,
   *  exported HTML). Each top-level object inside picks its states via `buttonStates`. Static
   *  renders (SVG/raster/video/Lottie exports, the editor at rest) show the Up state.
   *  Absent / false = an ordinary clip symbol (parity). */
  button?: boolean;
  /** 9-slice scaling (roadmap 13): guides inset from the symbol's content box. A scaled
   *  instance keeps its corners' size, stretches its edges along one axis and its middle both
   *  ways. Absent = ordinary scaling (parity). */
  scale9?: Scale9Grid;
  /** Sounds on the symbol's own timeline (roadmap 19): times are the symbol's internal clock, so
   *  each instance plays them as its own timeline reaches them, every loop. Absent = silent
   *  (parity). */
  audioClips?: AudioClip[];
  /** Button sounds (roadmap 19): an audio asset each instance plays as it enters a state, like a
   *  sound on Animate's Over or Down frame. Interactive players only. Absent = silent (parity). */
  buttonSounds?: Partial<Record<ButtonState, string>>;
}

/** A 9-slice grid: each guide's distance in from that edge of the symbol's content box (symbol
 *  units). The box is stored with the grid (symbol content keeps its authored coordinates, so it
 *  rarely starts at 0,0); absent box fields fall back to [0,width] x [0,height]. */
export interface Scale9Grid {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** The content box the insets are measured in. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

/** A 9-slice grid resolved against its box: every field present. */
export type Scale9Resolved = Required<Scale9Grid>;

/** The four states of a button symbol. `hit` content is never drawn; it only catches the pointer. */
export type ButtonState = 'up' | 'over' | 'down' | 'hit';

export type Asset = SvgAsset | AudioAsset | VectorAsset | SymbolAsset | TextAsset | ImageAsset | DataAsset;

/** An asset drawn as a fixed `width` x `height` box at its local origin (imported SVG or bitmap). */
export type BoxAsset = SvgAsset | ImageAsset;

/** Per-track effect: one biquad filter (absent = bypass). */
export interface AudioFilter {
  kind: 'lowpass' | 'highpass';
  /** Cutoff Hz. */
  frequency: number;
}

/** A mixer lane. Clips reference a track via `AudioClip.trackId`; a clip with no (or a dangling)
 *  trackId plays on the implicit DEFAULT track (gain 1, unmuted, no pan/filter) — legacy parity. */
export interface AudioTrack {
  id: string;
  name: string;
  /** 0..1 linear. */
  gain: number;
  muted: boolean;
  solo: boolean;
  /** -1..1; absent = 0 (center). */
  pan?: number;
  filter?: AudioFilter;
}

export interface AudioClip {
  id: string;
  assetId: string;
  /** Timeline time (seconds) at which the clip begins. */
  startTime: number;
  /** Source in-point (seconds into the audio asset). */
  inPoint: number;
  /** Source out-point (seconds into the audio asset). */
  outPoint: number;
  /** 0..1 linear gain. */
  volume: number;
  trackId?: string;
  /** Fade-in/out lengths in seconds (linear), clamped to clip length. Absent = no fade. */
  fadeIn?: number;
  fadeOut?: number;
  /** Sound sync (roadmap 19, Animate's Sync menu). Absent = 'stream' (parity): the sound follows
   *  the playhead, so playing from the middle of a clip plays from the middle of the sound.
   *  'event' plays the whole sound from its start and never mid-way; 'start' is 'event' that
   *  does not start while the same sound is already playing; 'stop' plays nothing and silences
   *  the same sound wherever it is playing at this clip's start. */
  sync?: SoundSync;
  /** Plays of the clip back to back (whole number, >= 2). Absent = once (parity). */
  repeat?: number;
  /** Repeat back to back until the timeline ends; wins over `repeat`. Absent = no loop. */
  loop?: true;
}

/** Sound sync modes (roadmap 19). */
export type SoundSync = 'event' | 'start' | 'stop' | 'stream';

export type DurationMode = 'auto' | 'manual';

export interface ProjectMeta {
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  durationMode: DurationMode;
  loop: boolean;
  /** File format major (the whole-number line that predates semver). Mirrors the major of
   *  `format`, so builds from before semver still refuse files they cannot read. */
  version: number;
  /** Semver file format (`FORMAT_VERSION`), stamped by every save. Absent in files saved
   *  before semver (format 12 and older) and on in-memory projects. */
  format?: string;
  /** The Savig app version (`SAVIG_VERSION`) that saved the file. Stamped with `format`. */
  savedWith?: string;
}

export type CameraAxis = 'x' | 'y' | 'zoom' | 'rotation';
/** Camera pose = what the camera looks at (M5 slice 8a). */
export interface CameraPose {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
}
export interface Camera {
  base: CameraPose;
  tracks: Partial<Record<CameraAxis, Keyframe[]>>;
  /** Camera modifiers (spec 2026-11-16-modifiers-everywhere): wiggle (camera shake) and loop per
   *  axis, applied by `sampleCamera`. Absent = none (parity). */
  modifiers?: Partial<Record<CameraAxis, PropertyModifier>>;
}

/** A transition INTO a scene from the previous one. `cut` = instant (default; absent ⇒ cut).
 *  `crossfade`/`dip` are authored in 8b-4; their overlap math is not implemented in 8b-1a. */
export type Transition =
  | { kind: 'cut' }
  | { kind: 'crossfade'; duration: number }
  | { kind: 'dip'; duration: number; color: string };

/** One shot in a multi-scene sequence. Scenes play in order on the master timeline.
 *  `objects` is the scene's own scene-graph (same shape as `Project.objects`); `duration` is the
 *  authored on-screen dwell (seconds); `camera` is the per-scene view transform (absent = identity). */
export interface Scene {
  id: string;
  name: string;
  objects: SceneObject[];
  duration: number;
  camera?: Camera;
  transitionIn?: Transition;
  /** Notes, tags and named timeline markers (roadmap 15 slice 7). Absent = none (parity). */
  notes?: string;
  tags?: string[];
  markers?: TimeMarker[];
}

/** Motion presets (spec 2026-11-15-motion-presets): the transform properties a preset animates. */
export type PresetProperty = 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity';

/** How a preset value relates to the object's value where the preset starts:
 *  `offset` base + v (position, rotation); `factor` base × v (scale, opacity); `absolute` v. */
export type PresetValueMode = 'offset' | 'factor' | 'absolute';

export interface PresetKey {
  /** 0..1 of the preset's duration. */
  t: number;
  v: number;
  /** Easing of the segment that starts here (default 'easeInOut'). */
  easing?: Easing;
}

export interface PresetTrack {
  mode: PresetValueMode;
  keys: PresetKey[];
}

export type MotionPresetCategory = 'entrance' | 'exit' | 'emphasis' | 'custom';

export interface MotionPreset {
  id: string;
  name: string;
  category: MotionPresetCategory;
  /** Default duration in seconds. */
  duration: number;
  tracks: Partial<Record<PresetProperty, PresetTrack>>;
}

/** A ruler guide (spec 2026-11-19-rulers-guides): axis 'x' is a vertical line at x = pos, axis
 *  'y' a horizontal line at y = pos, in root stage coordinates. Editor-only; never exported. */
export interface RulerGuide {
  axis: 'x' | 'y';
  pos: number;
}

export interface Project {
  meta: ProjectMeta;
  assets: Asset[];
  objects: SceneObject[];
  audioClips: AudioClip[];
  /** Optional animatable view transform over the whole artboard. Absent = identity (parity). */
  camera?: Camera;
  /** Multi-scene sequence (8b). Present ⇒ scenes are authoritative and `objects`/`camera` are empty.
   *  Absent ⇒ single-scene project (`objects`/`camera` authoritative) = byte-identical parity. */
  scenes?: Scene[];
  /** The user's own motion presets (spec 2026-11-15-motion-presets), saved with the project.
   *  Absent = none (parity). */
  motionPresets?: MotionPreset[];
  /** Mixer lanes (multitrack audio). Absent = single implicit lane — parity. */
  audioTracks?: AudioTrack[];
  /** M9 interactivity/scripting model (project-level variables + global handlers). Absent = zero
   *  interactivity, zero armed listeners, byte-identical behavior (parity). */
  interactions?: InteractionModel;
  /** Ruler guides on the root Stage. Absent = none (parity). */
  guides?: RulerGuide[];
  /** Library folders (roadmap 11), nestable via `parentId`; items point at one with `folderId`.
   *  Absent = a flat library (parity). */
  libraryFolders?: LibraryFolder[];
  /** Color swatches (roadmap 12): the project palette. Absent = none (parity). */
  swatches?: Swatch[];
  /** Document notes and tags (roadmap 15 slice 7). Absent = none (parity). */
  notes?: string;
  tags?: string[];
  /** Named timeline markers of a single-scene project (a multi-scene project keeps them on each
   *  scene). Absent = none (parity). */
  markers?: TimeMarker[];
  /** Publish settings (roadmap 17, spec 2026-12-15-html-publish-settings): how File > Export
   *  writes the HTML bundle. Absent = the original bundle, byte for byte (parity). */
  publish?: PublishSettings;
  /** Caption tracks (roadmap 19, spec 2026-12-16-captions-design), timed on the movie's master
   *  timeline: shown in the preview and the published player (with a CC toggle) and burned into
   *  video. Absent = none (parity). */
  captions?: CaptionTrack[];
  /** Saved eases (roadmap 18, spec 2026-12-16-saved-eases-design): named custom curves to reuse
   *  from the ease picker. Applying one copies its curve into the key, so they never affect
   *  rendering. Absent = none (parity). */
  eases?: SavedEase[];
}

/** A named custom easing curve saved with the document (roadmap 18). */
export interface SavedEase {
  id: string;
  name: string;
  easing: CubicBezierEasing;
}

/** HTML publish settings. Every field is optional; absent = the original bundle's behavior. */
export interface HtmlPublishSettings {
  /** How the artboard fills the window: 'fit' (letterbox, the default), 'fill' (cover, crops),
   *  'stretch' (distorts), 'none' (the artboard's own pixel size). */
  scale?: 'fit' | 'fill' | 'stretch' | 'none';
  /** With scale 'none': centre the artboard in the window (default) or pin it top-left. */
  align?: 'center' | 'top-left';
  /** Page background behind the artboard (CSS color; default #111). */
  background?: string;
  /** false = start paused on the poster frame; a click or tap starts playback. Default true. */
  autoplay?: boolean;
  /** Overrides the document's loop setting in the bundle. */
  loop?: boolean;
  /** Seconds: the frame shown before playback when autoplay is off (default 0). */
  posterTime?: number;
  /** A "Loading…" screen until the player has started. */
  preloader?: boolean;
  /** Page title (default: the document name). */
  title?: string;
  /** A description of the animation for screen readers (roadmap 19). */
  description?: string;
  /** Visitors who ask their system for reduced motion (roadmap 19): 'pause' starts paused on the
   *  poster frame until they click; absent or 'play' plays as usual. */
  reducedMotion?: 'play' | 'pause';
  /** Put the project and audio in separate JSON files next to index.html (needs a web server;
   *  smaller HTML, cacheable data). Default false: everything inline, opens from disk. */
  separateFiles?: boolean;
}

/** One caption cue (roadmap 19): seconds on the movie's (master) timeline. */
export interface CaptionCue {
  start: number;
  end: number;
  /** Plain text; '\n' breaks lines. */
  text: string;
}

/** A caption track imported from SRT or WebVTT (roadmap 19). */
export interface CaptionTrack {
  id: string;
  /** What the viewer picks it by, e.g. "English". */
  label: string;
  /** BCP 47 language tag, e.g. "en". */
  lang?: string;
  /** The track the player and video use (else the first). */
  default?: true;
  cues: CaptionCue[];
}

/** Accessibility for one object in published HTML (roadmap 19). */
export interface ObjectAccessibility {
  /** What a screen reader announces (aria-label). */
  name?: string;
  /** Longer description, read after the name. */
  description?: string;
  /** Keyboard order, 1 = first. Buttons without it follow the drawing order after numbered ones;
   *  on another object it makes it focusable. */
  tabIndex?: number;
  /** Decoration: hidden from screen readers. */
  hidden?: true;
}

export interface PublishSettings {
  html?: HtmlPublishSettings;
}


/** A color in the project palette (roadmap 12). A GLOBAL swatch stays linked to the fills and
 *  strokes painted from it: changing its color recolors them all. */
export interface Swatch {
  id: string;
  name: string;
  /** Normalized lowercase '#rrggbb'. */
  color: string;
  global?: boolean;
}

/** A folder in the asset library (roadmap 11). */
export interface LibraryFolder {
  id: string;
  name: string;
  /** Enclosing folder; absent = library root. */
  parentId?: string;
}

// --- M9 interactivity/scripting model (spec §3) -----------------------------------------------

/** Events dispatched on an authored OBJECT (via the interactive session's chain resolution).
 *  `hoverEnter`/`hoverLeave` are driven by `pointerAt` chain-diffing, never fired directly. */
export type PointerEventKind = 'click' | 'pointerdown' | 'pointerup' | 'hoverEnter' | 'hoverLeave' | 'drop';

/** Events dispatched PROJECT-WIDE (`InteractionModel.handlers`), never on an object. */
export type GlobalEventKind = 'keydown' | 'keyup' | 'sceneStart' | 'sceneEnd' | 'tick' | 'timer';

/** One imperative step inside a `Behavior`. */
export interface BehaviorAction {
  kind: 'play' | 'pause' | 'stop' | 'seek' | 'gotoScene' | 'setVar'
      | 'show' | 'hide' | 'setOpacity' | 'setPosition' | 'setText'
      | 'playSound' | 'stopSound' | 'stopAllSounds'
      | 'clipPlay' | 'clipStop' | 'clipGoto' | 'clipStep'
      | 'startDrag' | 'stopDrag'
      | 'startTimer' | 'stopTimer' | 'openUrl' | 'setRotation' | 'setScale' | 'setFill';
  /** Literal args: gotoScene.sceneId (scene id), setVar.name, targetId (object id).
   *  Expression args (SavigScript source strings, evaluated at fire time):
   *  seek.time, setVar.value, setOpacity.value, setPosition.dx/.dy, setText.value.
   *  Sounds (roadmap 19): playSound.assetId (an audio asset id) + optional playSound.volume
   *  (expression, 0..1); stopSound.assetId; stopAllSounds takes none.
   *  Movie clips (roadmap 20): clipPlay / clipStop run or hold a symbol instance's own timeline;
   *  clipGoto jumps it to clipGoto.frame (expression, 1-based) or clipGoto.label (a frame label
   *  inside the symbol), then plays when clipGoto.play is 'true' and stops otherwise; clipStep
   *  moves it clipStep.by frames (expression, default 1; negative steps back) and stops.
   *  Drag and drop (roadmap 20): startDrag makes the target follow the pointer (startDrag.lockCenter
   *  'true' centres it on the pointer) until the next pointer release or a stopDrag; the dragged
   *  object then gets a `drop` event.
   *  Timers, links and looks (roadmap 20): startTimer.name + startTimer.seconds (expression) fires
   *  the `timer` handlers whose `key` is that name once, or every interval when startTimer.repeat
   *  is 'true'; stopTimer.name cancels one. openUrl.url (literal http(s) / mailto link) opens in
   *  this window, or a new one when openUrl.newWindow is 'true'. setRotation.value (degrees),
   *  setScale.x / setScale.y (factors; y defaults to x) and setFill.value (a colour expression)
   *  change an object's look on top of its animation, about its centre.
   *  targetId absent ⇒ the behavior's own object; project-level handlers MUST name one
   *  for object actions. */
  args?: Record<string, string>;
  /** Guard expression; absent = always. Non-boolean or errored guard ⇒ action skipped. */
  if?: string;
}

/** One event → actions binding. Lives either on a `SceneObject.behaviors` (pointer events only)
 *  or on `InteractionModel.handlers` (global events only; validate rejects the mismatched kind
 *  on either side — see spec §3). */
export interface Behavior {
  id: string;
  event: PointerEventKind | GlobalEventKind;
  /** keydown/keyup: exact `KeyboardEvent.key` match ('ArrowLeft', ' ', 'a'). Auto-repeat
   *  (`event.repeat`) is ignored. timer (roadmap 20): the timer's name. */
  key?: string;
  /** sceneStart/sceneEnd: scene id; absent = every scene. */
  sceneId?: string;
  actions: BehaviorAction[];
}

/** Project-level interactivity: declared variables (for well-defined reset semantics) plus
 *  global event handlers. Absent ⇒ zero interactivity, byte-identical behavior (parity). */
export interface InteractionModel {
  /** Declared upfront so reset semantics and validation are well-defined. Variables are
   *  DYNAMICALLY typed at runtime — a `setVar` may store a different type; validate does not
   *  attempt static type-checking. */
  variables?: Array<{ name: string; initial: number | string | boolean }>;
  /** Global handlers (keydown/keyup/sceneStart/sceneEnd/tick only). */
  handlers?: Behavior[];
}

/** A runtime patch applied on top of an authored object's normal per-frame render (M9
 *  interactivity `InteractiveSession.overrides()`). Explicit values, never deleted once set —
 *  `show` stores `hidden: false` rather than removing the entry, so a flipped override can't
 *  leave a stale attribute behind on the apply pass. Keyed by AUTHORED object id; expanded onto
 *  actual leaf renderIds via `expandOverrides`. */
export interface ObjectOverride {
  hidden?: boolean;
  /** 0..1, clamped. */
  opacity?: number;
  dx?: number;
  dy?: number;
  text?: string;
  /** Roadmap 20: degrees added to the object's rotation, and factors on its scale, about the
   *  stage-space pivot (pivotX, pivotY) — its drawn centre when the script first set them. */
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  pivotX?: number;
  pivotY?: number;
  /** Roadmap 20: a fill colour that replaces the object's painted fills. */
  fill?: string;
}
