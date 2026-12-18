import {
  resolveBitmapFill,
  warpedPath,
  filterFieldInput,
  measureTextRun,
  richTextElement,
  textAlignOf,
  textFieldDisplay,
  withFieldDisplay,
  isRichText,
  richTextAnimatorAttrs,
  sampleTextAnimator,
  textUnitAttrs,
  buildTransform,
  computeCameraTransform,
  computeProjectDuration,
  computeSceneCameraTransform,
  filterPrimitives,
  flattenInstances,
  fmt,
  geometryToSvgAttrs,
  gradientAttrs,
  gradientStopAttrs,
  hasWidthProfile,
  pathBounds,
  pathToD,
  pathToDRings,
  resolveAnchor,
  resolveBooleanRings,
  resolveTextPath,
  sampleFilters,
  sampleObject,
  skinnedPath,
  sceneAtTime,
  trimToDashAttrs,
  widthStrokeD,
  scaledStrokeWidth,
  brushSource,
  brushStrokeDs,
  hasStrokeBrush,
} from '@savig/engine';
import type { ButtonState, Camera, ObjectOverride, FilterPrimitive, Gradient, InstanceLeaf, Project, SceneObject, TextAsset, TextUnitAttrs, Value } from '@savig/engine';

/** `CSS.escape` where the platform has it (browsers), else the CSSOM serialization algorithm. Bare
 *  Node (headless renders through jsdom, the MCP server, the CLI) has no global `CSS`, which used
 *  to break multi-scene, gradient and text-path renders there (roadmap 15 slice 3). */
export function cssEscape(value: string): string {
  const g = globalThis as { CSS?: { escape?: (s: string) => string } };
  if (typeof g.CSS?.escape === 'function') return g.CSS.escape(value);
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const ch = value.charAt(i);
    if (code === 0) out += '\uFFFD';
    else if ((code >= 0x01 && code <= 0x1f) || code === 0x7f || (i === 0 && code >= 0x30 && code <= 0x39) || (i === 1 && code >= 0x30 && code <= 0x39 && value.charCodeAt(0) === 0x2d)) {
      out += `\\${code.toString(16)} `;
    } else if (i === 0 && value.length === 1 && code === 0x2d) out += `\\${ch}`;
    else if (code >= 0x80 || code === 0x2d || code === 0x5f || (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) out += ch;
    else out += `\\${ch}`;
  }
  return out;
}

export interface FrameItem {
  objectId: string;
  transform: string;
  opacity: string;
  /** Present only for vector objects: SVG attribute name -> value for the inner shape. */
  geometry?: Record<string, string>;
  /** Present only for MORPHED path objects: the inner <path>'s `d` for this frame. */
  pathD?: string;
  /** Present only for vector objects with an animated fill/stroke color track. */
  fill?: string;
  stroke?: string;
  /** Present only for vector objects with an animated fill/stroke gradient track. */
  fillGradient?: Gradient;
  strokeGradient?: Gradient;
  /** Present only for vector objects with an animated stroke-dashoffset track. */
  strokeDashoffset?: string;
  /** Stroke scale mode (roadmap 19): the stroke-width that keeps the stroke's thickness as the
   *  mode asks under this frame's transform. Absent for normal strokes (parity). */
  strokeWidth?: string;
  /** Present only for vector objects with a trim path: the per-frame dash pattern
   *  (the window WIDTH animates with start/end, so dasharray must update per frame). */
  strokeDasharray?: string;
  /** Variable-width stroke (spec 2026-11-18-variable-width): the `[data-savig-width]` outline's
   *  `d` when the path changes this frame, and its fill when the stroke colour animates (the
   *  colour lands on the outline instead of the shape's `stroke`). */
  widthD?: string;
  widthFill?: string;
  /** Art / pattern brush (roadmap 20): each `[data-savig-brush]` piece's `d` when the path
   *  changes this frame. The brush keeps its drawing's colours, so no stroke paint updates. */
  brushD?: string[];
  /** Present only for a text object with a BOUND + resolvable `textPath` (Task 2): the bound
   *  path's current-frame world-space `d` (updates the `savig-textpath-<objectId>` def) and its
   *  pathLength-normalized startOffset (updates the `<textPath>` child's attribute). Absent when
   *  unbound or the binding fails to resolve (dangling/live-boolean/non-path target) — the item
   *  then falls back to its own `transform` like any other object (fallback parity). */
  textPathD?: string;
  textPathStartOffset?: string;
  /** Present only for a text object with a `textAnimator` (spec 2026-11-16-text-animator): each
   *  unit's tspan attributes at this frame, in unit order. */
  textUnits?: TextUnitAttrs[];
  /** Present only for leaves under a frame-by-frame layer key (spec 2026-11-07): whether that
   *  key is on screen this frame. Uses the SVG `visibility` attribute — NOT `display` — so it
   *  stays orthogonal to M9's display-based show/hide overrides, and an unexposed drawing also
   *  drops out of pointer hit-testing. Absent = not frame-controlled (parity). */
  visibility?: 'visible' | 'hidden';
  /** Filters (spec 2026-11-13-filters): present only on a FILTER-DEF item — one per unique
   *  `<filter>` def (objectId = the def id, which is also its `data-savig-object`). Carries the
   *  def's primitives at this frame; `transform`/`opacity` are '' and never applied. */
  kind?: 'filter' | 'clip';
  filterPrims?: FilterPrimitive[];
}

// Single definition of "sampled state -> SVG attributes", shared by the editor Stage and the export
// runtime (the parity test locks them to identical output). Multi-scene (8b): render the ACTIVE
// scene at master time `time` via a scene-scoped Project view, with scene-namespaced object ids.
// Single-scene (`scenes` absent): byte-identical to before — no view, no prefix.
/** Interactive state a player passes into a frame (spec 2026-11-19-button-symbols). */
export interface FrameOptions {
  /** Current state of each button instance, keyed by authored instance id; unlisted = Up. */
  buttonStates?: ReadonlyMap<string, ButtonState>;
  /** The editor previewing one state of the button symbol being edited (see FlattenOptions). */
  rootButtonState?: ButtonState | 'all';
  /** Camera depth (roadmap 16): draw depth / attached-to-camera layers in their own camera.
   *  Default true (players and exports); the editor passes false when not looking through the
   *  camera, so the Stage shows the authored, world-space layout. */
  cameraDepth?: boolean;
  /** Movie-clip control (roadmap 20): script-controlled instances' internal times, keyed by
   *  authored instance id (InteractiveSession.clipTimes()). Absent = authored timing. */
  clipTimes?: ReadonlyMap<string, number>;
}

export function computeFrame(project: Project, time: number, opts?: FrameOptions): FrameItem[] {
  if (!project.scenes) return computeFrameForScene(project, time, null, computeProjectDuration(project), opts);
  const { primary, outgoing } = sceneAtTime(project, time);
  // Each scene draws through its own camera (depth layers need it to correct against).
  const view = (scene: { objects: Project['objects']; camera?: Camera }): Project => ({ ...project, objects: scene.objects, camera: scene.camera, scenes: undefined });
  const items = computeFrameForScene(view(primary.scene), primary.localTime, primary.scene.id, primary.scene.duration, opts);
  if (outgoing) items.push(...computeFrameForScene(view(outgoing.scene), outgoing.localTime, outgoing.scene.id, outgoing.scene.duration, opts));
  return items;
}

/** End hold for frame-by-frame exposure: a key's span is half-open [start, end), so the exact
 *  end instant of the timeline (where a non-looping player, a seek-to-end, or an export's final
 *  sample lands) would show no drawing at all. At/after `endTime`, exposure is read half a frame
 *  earlier instead — the last frame's drawing — the way Flash stops on its last frame. Exposure
 *  is constant within a frame (keys are frame-snapped), so this changes nothing else. */
function exposureHoldTime(localTime: number, endTime: number | undefined, fps: number): number | null {
  if (endTime === undefined || !(endTime > 0) || !(fps > 0) || localTime < endTime - 1e-6) return null;
  return Math.max(0, endTime - 0.5 / fps);
}

// Compute the frame for ONE scene's object list at `localTime`. `sceneProject` is a Project whose
// `.objects` is the scene's scene-graph (for single-scene this is the project itself). When `sceneId`
// is non-null (multi-scene), every objectId is namespaced `"<sceneId>:<renderId>"` so the runtime
// node-map keys never collide across scenes; null ⇒ no prefix ⇒ byte-identical single-scene output.
export function computeFrameForScene(
  sceneProject: Project,
  localTime: number,
  sceneId: string | null,
  endTime?: number,
  opts?: FrameOptions,
): FrameItem[] {
  const flattenOpts = {
    guides: true, buttonStates: opts?.buttonStates, rootButtonState: opts?.rootButtonState,
    cameraDepth: opts?.cameraDepth !== false, clipTimes: opts?.clipTimes,
  };
  const assetsById = new Map(sceneProject.assets.map((a) => [a.id, a] as const));
  const holdTime = exposureHoldTime(localTime, endTime, sceneProject.meta.fps);
  const heldExposure = holdTime === null
    ? null
    : new Map(flattenInstances(sceneProject, holdTime, flattenOpts).map((l) => [l.renderId, l.exposed] as const));
  // flattenInstances is the single scene-walker: it skips group containers (folding their
  // transform into `leaf.transformPrefix`), expands symbol instances (composing transform +
  // opacity, namespacing the id), and emits drawable leaves in draw order — keyed by renderId
  // (== object id for a non-instanced object, so a symbol-free project is byte-identical).
  // Guides included: the painter must reach the editor's guide nodes; exports emit none, and
  // applyFrameToNodes skips items with no node.
  const leaves = flattenInstances(sceneProject, localTime, flattenOpts);
  const items = leaves
    .map((leaf): FrameItem | null => {
      const obj = leaf.object;
      const asset = assetsById.get(obj.assetId);
      const state = sampleObject(obj, leaf.localTime, asset?.kind === 'vector' ? asset.primitive : undefined);
      const shapeType = asset && asset.kind === 'vector' ? asset.shapeType : undefined;
      const pathBox =
        asset && asset.kind === 'vector' && asset.shapeType === 'path'
          ? pathBounds(state.path ?? asset.path ?? { nodes: [], closed: false })
          : undefined;
      const { anchorX, anchorY } = resolveAnchor(obj, state, shapeType, pathBox);
      // Text-on-path (Task 2): a bound + resolvable textPath means the bound path's `worldD`
      // already carries the TARGET's full world transform chain (own + all its ancestors) —
      // the text's own transform (own state + its OWN, unrelated, ancestor prefix) must be
      // ignored entirely, matching the static export's identity-transform choice, so
      // applyFrameToNodes doesn't fight the def-driven position with a per-frame transform.
      const resolvedTextPath =
        asset?.kind === 'text' && obj.textPath ? resolveTextPath(sceneProject, obj, leaf.localTime) : null;
      const item: FrameItem = {
        objectId: sceneId ? `${sceneId}:${leaf.renderId}` : leaf.renderId,
        transform: resolvedTextPath
          ? ''
          : (leaf.transformPrefix ? leaf.transformPrefix + ' ' : '') + buildTransform(state, anchorX, anchorY),
        opacity: fmt(state.opacity * leaf.opacityFactor),
      };
      const exposed = heldExposure && heldExposure.has(leaf.renderId) ? heldExposure.get(leaf.renderId) : leaf.exposed;
      if (exposed !== undefined) item.visibility = exposed ? 'visible' : 'hidden';
      if (resolvedTextPath) {
        item.textPathD = resolvedTextPath.worldD;
        item.textPathStartOffset = fmt(resolvedTextPath.startOffset);
      }
      if (asset?.kind === 'text' && obj.textAnimator && !asset.field) {
        // Rich text (roadmap 17) draws one unit tspan per (line, unit) piece; a text on a path
        // keeps the one-line markup.
        item.textUnits =
          !resolvedTextPath && isRichText(asset)
            ? richTextAnimatorAttrs(asset, obj.textAnimator, leaf.localTime)
            : textUnitAttrs(sampleTextAnimator(obj.textAnimator, asset.content, leaf.localTime));
      }
      if (shapeType && shapeType !== 'path' && state.geometry) {
        item.geometry = geometryToSvgAttrs(shapeType, state.geometry);
      }
      // Variable-width stroke: drawn as a filled outline next to the shape (never on a boolean).
      // Art / pattern brush (roadmap 20): the stroke draws a library drawing bent along the path.
      const brush =
        asset?.kind === 'vector' && asset.shapeType === 'path' && !obj.boolean && hasStrokeBrush(asset.style)
          ? brushSource(sceneProject.assets, asset.style.strokeBrush.assetId)
          : null;
      const profiled = !brush && asset?.kind === 'vector' && asset.shapeType === 'path' && !obj.boolean && hasWidthProfile(asset.style);
      const noLine = profiled || !!brush;
      if (obj.boolean) {
        // Live boolean: recompute the clipped result at this frame's time (animates with
        // the operands). World-space rings rendered as a compound evenodd `d`.
        const rings = resolveBooleanRings(sceneProject, obj, leaf.localTime);
        item.pathD = rings.length > 0 ? pathToDRings(rings[0], rings.slice(1)) : '';
      } else {
        // Bone skinning: the outline bent by its bones at this frame (spec 2026-11-14).
        // Asset Warp (roadmap 18): the outline bent by its pins at this frame.
        const framePath =
          obj.skin && asset?.kind === 'vector' && asset.shapeType === 'path'
            ? skinnedPath(sceneProject.objects, obj, state.path ?? asset.path ?? { nodes: [], closed: false }, leaf.localTime)
            : obj.pinWarp && asset?.kind === 'vector' && asset.shapeType === 'path'
              ? warpedPath(obj, state.path ?? asset.path ?? { nodes: [], closed: false }, leaf.localTime)
              : state.path;
        if (framePath) {
          item.pathD = pathToD(framePath);
          if (profiled && asset?.kind === 'vector') item.widthD = widthStrokeD(framePath, asset.style);
          if (brush && asset?.kind === 'vector' && asset.style.strokeBrush) item.brushD = brushStrokeDs(framePath, asset.style.strokeBrush, brush);
        }
      }
      // A gradient paint (baked into the initial markup as url(#…)) wins over a
      // color track: emitting a per-frame hex here would clobber the gradient ref
      // via applyFrameToNodes.
      // A bitmap fill (roadmap 18) is a static pattern in that same url(#…) slot: no color or
      // gradient track may repaint it.
      const hasBitmapFill = !!resolveBitmapFill(asset, assetsById);
      const hasFillGradient =
        hasBitmapFill || (asset?.kind === 'vector' && !!asset.style.fillGradient) || state.fillGradient !== undefined;
      const hasStrokeGradient =
        (asset?.kind === 'vector' && !!asset.style.strokeGradient) || state.strokeGradient !== undefined;
      if (state.fill !== undefined && !hasFillGradient) item.fill = state.fill;
      if (state.stroke !== undefined && !hasStrokeGradient) {
        if (profiled) item.widthFill = state.stroke;
        else if (!brush) item.stroke = state.stroke;
      }
      if (state.fillGradient !== undefined && !hasBitmapFill) item.fillGradient = state.fillGradient;
      if (state.strokeGradient !== undefined) item.strokeGradient = state.strokeGradient;
      if (state.strokeDashoffset !== undefined && !noLine) item.strokeDashoffset = fmt(state.strokeDashoffset);
      if (asset?.kind === 'vector' && asset.style.strokeScale && !noLine && !obj.boolean) {
        const w = scaledStrokeWidth(asset.style, item.transform);
        if (w !== undefined) item.strokeWidth = fmt(w);
      }
      const hasDashPattern =
        asset?.kind === 'vector' && !!asset.style.strokeDasharray && asset.style.strokeDasharray.length > 0;
      if (state.trim && !hasDashPattern && !noLine) {
        const attrs = trimToDashAttrs(state.trim);
        item.strokeDasharray = attrs['stroke-dasharray'];
        item.strokeDashoffset = attrs['stroke-dashoffset']; // trim phase supersedes any dashOffsetTrack value
      }
      return item;
    })
    .filter((it): it is FrameItem => it !== null);
  items.push(...filterItems(leaves, sceneId));
  items.push(...liveClipItems(leaves, sceneId));
  return items;
}

/** 9-slice scaling (roadmap 13): one 'clip' item per unique LIVE clip (a 9-slice cell), carrying
 *  its rect's transform this frame (objectId = the clip id, which the rect carries as its
 *  data-savig-object). None without 9-slice instances (parity). */
function liveClipItems(leaves: InstanceLeaf[], sceneId: string | null): FrameItem[] {
  const out: FrameItem[] = [];
  const seen = new Set<string>();
  for (const leaf of leaves) {
    if (!leaf.clipLive || !leaf.clipId) continue;
    const id = sceneId ? `${sceneId}:${leaf.clipId}` : leaf.clipId;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ objectId: id, transform: leaf.clipTransform ?? '', opacity: '', kind: 'clip' });
  }
  return out;
}

/** One FrameItem per unique filter def referenced by the leaves' wrap chains, in first-reference
 *  order. None when no leaf carries a `wrapChain` (parity). */
function filterItems(leaves: InstanceLeaf[], sceneId: string | null): FrameItem[] {
  const out: FrameItem[] = [];
  const seen = new Set<string>();
  for (const leaf of leaves) {
    for (const ref of leaf.wrapChain ?? []) {
      if (ref.kind !== 'filter') continue;
      const id = sceneId ? `${sceneId}:${ref.id}` : ref.id;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ objectId: id, transform: '', opacity: '', kind: 'filter', filterPrims: filterPrimitives(sampleFilters(ref.owner, ref.time)) });
    }
  }
  return out;
}

/** Rebuild a `<filter>` def's children from primitives via createElementNS (gradient precedent:
 *  never innerHTML). Shared by the runtime and the editor painter. */
export function applyFilterPrims(def: Element, prims: FilterPrimitive[]): void {
  while (def.firstChild) def.removeChild(def.firstChild);
  const build = (parent: Element, list: FilterPrimitive[]) => {
    for (const p of list) {
      const el = parent.ownerDocument!.createElementNS(SVG_NS, p.tag);
      for (const [k, v] of Object.entries(p.attrs)) el.setAttribute(k, v);
      if (p.children) build(el, p.children);
      parent.appendChild(el);
    }
  };
  build(def, prims);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

// Mutate a gradient <defs> element in place: imperative coordinate attrs + fully
// rebuilt <stop> children (robust to stop-count changes across keyframes). Stops
// are built via createElementNS (NOT innerHTML — SVG-namespaced innerHTML is
// unreliable in jsdom) and share gradientStopAttrs with the string emitter, so
// runtime == export == Stage by construction.
function applyGradientToElement(node: Element, id: string, g: Gradient): void {
  const owner = (node as SVGElement).ownerSVGElement;
  const root = owner ?? (node.getRootNode() as Document | null);
  const def = root && 'querySelector' in root ? root.querySelector(`#${cssEscape(id)}`) : null;
  if (!def) return; // defensive: never throw mid-frame if the def is missing
  for (const [attr, value] of Object.entries(gradientAttrs(g))) {
    def.setAttribute(attr, value);
  }
  while (def.firstChild) def.removeChild(def.firstChild);
  const doc = def.ownerDocument;
  for (const s of g.stops) {
    const stop = doc.createElementNS(SVG_NS, 'stop');
    for (const [attr, value] of Object.entries(gradientStopAttrs(s))) {
      stop.setAttribute(attr, value);
    }
    def.appendChild(stop);
  }
}

// Applies a computed frame to live SVG nodes. Wrapper nodes
// (`[data-savig-object]`) take transform/opacity; vector objects also update the
// inner shape element (the wrapper's only child) with the geometry attributes.
// Shared by the standalone runtime player AND the editor's imperative painter.
export function applyFrameToNodes(nodes: Map<string, Element>, items: FrameItem[]): void {
  for (const item of items) {
    const node = nodes.get(item.objectId);
    if (!node) continue;
    if (item.kind === 'filter') {
      if (item.filterPrims) applyFilterPrims(node, item.filterPrims);
      continue;
    }
    if (item.kind === 'clip') {
      node.setAttribute('transform', item.transform);
      continue;
    }
    node.setAttribute('transform', item.transform);
    node.setAttribute('opacity', item.opacity);
    if (item.visibility !== undefined) node.setAttribute('visibility', item.visibility);
    if (item.geometry) {
      const shape = node.firstElementChild;
      if (shape) {
        for (const [attr, value] of Object.entries(item.geometry)) {
          shape.setAttribute(attr, value);
        }
      }
    }
    if (item.pathD !== undefined) {
      const shape = node.firstElementChild;
      if (shape) shape.setAttribute('d', item.pathD);
    }
    if (item.fill !== undefined || item.stroke !== undefined) {
      const shape = node.firstElementChild;
      if (shape) {
        if (item.fill !== undefined) shape.setAttribute('fill', item.fill);
        if (item.stroke !== undefined) shape.setAttribute('stroke', item.stroke);
      }
    }
    if (item.fillGradient) applyGradientToElement(node, `savig-grad-${item.objectId}-fill`, item.fillGradient);
    if (item.strokeGradient) applyGradientToElement(node, `savig-grad-${item.objectId}-stroke`, item.strokeGradient);
    if (item.strokeDashoffset !== undefined) {
      const shape = node.firstElementChild;
      if (shape) shape.setAttribute('stroke-dashoffset', item.strokeDashoffset);
    }
    if (item.strokeWidth !== undefined) {
      const shape = node.firstElementChild;
      if (shape) shape.setAttribute('stroke-width', item.strokeWidth);
    }
    if (item.strokeDasharray !== undefined) {
      const shape = node.firstElementChild;
      if (shape) {
        shape.setAttribute('stroke-dasharray', item.strokeDasharray);
        shape.setAttribute('pathLength', '1'); // idempotent; robust if initial markup predates trim
      }
    }
    if (item.widthD !== undefined || item.widthFill !== undefined) {
      const outline = node.querySelector('[data-savig-width]');
      if (outline) {
        if (item.widthD !== undefined) outline.setAttribute('d', item.widthD);
        if (item.widthFill !== undefined) outline.setAttribute('fill', item.widthFill);
      }
    }
    if (item.brushD !== undefined) {
      const pieces = node.querySelectorAll('[data-savig-brush] > path');
      item.brushD.forEach((d, i) => pieces[i]?.setAttribute('d', d));
    }
    if (item.textUnits) {
      const spans = node.querySelectorAll('tspan[data-savig-unit]');
      item.textUnits.forEach((a, i) => {
        const el = spans[i];
        if (!el) return;
        el.setAttribute('dx', a.dx);
        el.setAttribute('dy', a.dy);
        el.setAttribute('rotate', a.rotate);
        el.setAttribute('fill-opacity', a.opacity);
        el.setAttribute('stroke-opacity', a.opacity);
      });
    }
    if (item.textPathD !== undefined) {
      // Mirrors applyGradientToElement's defensive root/ownerSVG resolution: the def lives
      // in <defs> (or elsewhere in the document), not under this node, so a plain
      // node.querySelector wouldn't find it.
      const owner = (node as SVGElement).ownerSVGElement;
      const root = owner ?? (node.getRootNode() as Document | null);
      const def = root && 'querySelector' in root
        ? root.querySelector(`#${cssEscape(`savig-textpath-${item.objectId}`)}`)
        : null;
      if (def) def.setAttribute('d', item.textPathD);
      if (item.textPathStartOffset !== undefined) {
        const tp = node.querySelector('textPath');
        if (tp) tp.setAttribute('startOffset', item.textPathStartOffset);
      }
    }
  }
}

/** Update the camera view-transform group (slice 8a) under `root` for `time`. No-op when the
 *  project has no camera (no `[data-savig-camera]` group is emitted). Shared by the runtime, the
 *  headless frame renderer, and (future) the editor so all paths animate the camera identically. */
export function applyCamera(root: ParentNode, project: Project, time: number): void {
  const el = root.querySelector('[data-savig-camera]');
  if (!el) return;
  const transform = computeCameraTransform(project, time);
  if (transform !== null) el.setAttribute('transform', transform);
}

// Set a scene group's display + opacity in one call. `opacity=null` clears any previously set ramp.
function setGroupState(g: Element, display: boolean, opacity: number | null): void {
  const style = (g as unknown as { style: CSSStyleDeclaration }).style;
  style.display = display ? '' : 'none';
  style.opacity = opacity === null ? '' : String(opacity);
}

// Apply scene `sceneId`'s camera at `localTime` to the [data-savig-camera] group inside its scene group.
function applySceneGroupCamera(root: ParentNode, project: Project, sceneId: string, camera: Camera | undefined, localTime: number): void {
  const group = root.querySelector(`[data-savig-scene="${cssEscape(sceneId)}"]`);
  const camEl = group ? group.querySelector('[data-savig-camera]') : null;
  if (!camEl) return;
  const t = computeSceneCameraTransform(camera, project.meta.width, project.meta.height, localTime);
  if (t !== null) camEl.setAttribute('transform', t);
}

// Lazily create the full-frame dip overlay rect (top z, appended to the SVG root). Idempotent.
function ensureDipOverlay(root: ParentNode, project: Project): Element | null {
  const existing = root.querySelector('[data-savig-dip]');
  if (existing) return existing;
  const doc = (root as Element).ownerDocument ?? null;
  if (!doc) return null;
  const rect = doc.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('data-savig-dip', '');
  rect.setAttribute('x', '0');
  rect.setAttribute('y', '0');
  rect.setAttribute('width', fmt(project.meta.width));
  rect.setAttribute('height', fmt(project.meta.height));
  rect.setAttribute('opacity', '0');
  (rect as unknown as { style: CSSStyleDeclaration }).style.display = 'none';
  (root as Element).appendChild(rect); // last child ⇒ top z
  return rect;
}

/** Apply a master-time frame to a (possibly multi-scene) live SVG. Single-scene (no project.scenes):
 *  identical to before (applyFrameToNodes + applyCamera). Multi-scene: show/hide scene groups per
 *  the current transition (crossfade opacity ramp, dip overlay, or cut), apply each visible scene's
 *  own camera. Shared by the runtime player and the headless raster. */
export function applyProjectFrame(
  root: ParentNode,
  nodes: Map<string, Element>,
  project: Project,
  time: number,
  opts?: FrameOptions,
): void {
  applyFrameToNodes(nodes, computeFrame(project, time, opts));
  if (!project.scenes) {
    applyCamera(root, project, time);
    return;
  }
  const { primary, outgoing } = sceneAtTime(project, time);
  const existingOverlay = root.querySelector('[data-savig-dip]');
  const transition = outgoing ? primary.scene.transitionIn : undefined;
  const dip = transition && transition.kind === 'dip' ? transition : null;
  const crossfade = !!(transition && transition.kind === 'crossfade');

  // Decide per-group visibility + opacity for this frame.
  const outgoingId = outgoing ? outgoing.scene.id : null;
  let primaryVisible = true;
  let primaryOpacity: number | null = null; // null = clear (full opacity)
  let outgoingVisible = !!outgoing;
  const outgoingOpacity: number | null = null;

  if (outgoing && crossfade) {
    primaryOpacity = outgoing.progress; // incoming fades in 0→1
    // outgoing stays full (outgoingOpacity stays null)
  } else if (outgoing && dip) {
    // Dip: show outgoing during first half / incoming during second half; overlay covers the cut.
    const second = outgoing.progress >= 0.5;
    primaryVisible = second;
    outgoingVisible = !second;
  }

  root.querySelectorAll('[data-savig-scene]').forEach((g) => {
    const id = g.getAttribute('data-savig-scene');
    if (id === primary.scene.id) setGroupState(g, primaryVisible, primaryOpacity);
    else if (id === outgoingId) setGroupState(g, outgoingVisible, outgoingOpacity);
    else setGroupState(g, false, null);
  });

  // Apply each visible scene's own camera at its local time.
  applySceneGroupCamera(root, project, primary.scene.id, primary.scene.camera, primary.localTime);
  if (outgoing) applySceneGroupCamera(root, project, outgoing.scene.id, outgoing.scene.camera, outgoing.localTime);

  // Dip overlay: triangle ramp 0→1→0 over the overlap in the dip color. Created lazily.
  if (outgoing && dip) {
    const rect = existingOverlay ?? ensureDipOverlay(root, project);
    if (rect) {
      const p = outgoing.progress;
      const cover = p < 0.5 ? p / 0.5 : (1 - p) / 0.5;
      rect.setAttribute('fill', dip.color);
      rect.setAttribute('opacity', fmt(cover));
      (rect as unknown as { style: CSSStyleDeclaration }).style.display = '';
    }
  } else if (existingOverlay) {
    (existingOverlay as unknown as { style: CSSStyleDeclaration }).style.display = 'none';
  }
}

// ── Dynamic and input text fields (roadmap 17 slice 3) ───────────────────────────────────────
// One DOM pass shared by the exported player and the editor's preview: a field's <text> is
// rebuilt whenever the text it shows changes, and an input field gets a typing box (a
// foreignObject inside the object's own <g>, so it moves with it) whose edits set the variable.

const XHTML_NS = 'http://www.w3.org/1999/xhtml';

/** The authored object id of a node's renderId (`scene:inst/leaf` → `leaf`). */
function leafObjectId(renderId: string): string {
  const afterScene = renderId.slice(renderId.lastIndexOf(':') + 1);
  return afterScene.slice(afterScene.lastIndexOf('/') + 1);
}

export function applyTextFields(
  nodes: Map<string, Element>,
  fields: Map<string, { object: SceneObject; asset: TextAsset }>,
  vars: ReadonlyMap<string, Value>,
  onInput: (variable: string, value: string) => void,
): void {
  if (fields.size === 0) return;
  for (const [renderId, node] of nodes) {
    const f = fields.get(leafObjectId(renderId));
    if (!f) continue;
    const { asset } = f;
    const display = textFieldDisplay(asset, vars);
    const doc = node.ownerDocument;
    let textEl = node.querySelector(':scope > text');
    if (node.getAttribute('data-savig-field-text') !== display || !textEl) {
      const holder = doc.createElementNS(SVG_NS, 'g');
      holder.innerHTML = richTextElement(withFieldDisplay(asset, display), undefined, 0, measureTextRun);
      const fresh = holder.firstElementChild;
      if (fresh) {
        if (textEl) textEl.replaceWith(fresh);
        else node.insertBefore(fresh, node.firstChild);
        textEl = fresh;
      }
      node.setAttribute('data-savig-field-text', display);
    }
    const field = asset.field!;
    if (field.kind !== 'input' || !field.variable || !textEl) continue;
    (textEl as SVGElement).style.visibility = 'hidden';
    let fo = node.querySelector(':scope > foreignObject[data-savig-input]');
    const multiline = asset.width !== undefined || asset.content.includes('\n');
    if (!fo) {
      fo = doc.createElementNS(SVG_NS, 'foreignObject');
      fo.setAttribute('data-savig-input', field.variable);
      const box = doc.createElementNS(XHTML_NS, multiline ? 'textarea' : 'input') as HTMLInputElement | HTMLTextAreaElement;
      box.setAttribute('aria-label', asset.name || field.variable);
      if (field.maxChars) box.maxLength = field.maxChars;
      const lh = asset.lineHeight ?? 1.2;
      box.setAttribute(
        'style',
        `box-sizing:border-box;width:100%;height:100%;margin:0;padding:0;border:none;outline:1px solid rgba(127,127,127,.5);` +
          `background:transparent;resize:none;overflow:hidden;color:${asset.fill};` +
          `font:${asset.italic ? 'italic ' : ''}${asset.bold ? 'bold ' : ''}${asset.fontSize}px/${lh} ${asset.fontFamily ?? 'sans-serif'};` +
          `text-align:${textAlignOf(asset) === 'center' ? 'center' : textAlignOf(asset) === 'right' ? 'right' : 'left'}`,
      );
      const variable = field.variable;
      box.addEventListener('input', () => {
        const clean = filterFieldInput(field, box.value);
        if (clean !== box.value) box.value = clean;
        onInput(variable, clean);
      });
      // Typing never reaches the player's key behaviors.
      box.addEventListener('keydown', (e) => e.stopPropagation());
      box.addEventListener('keyup', (e) => e.stopPropagation());
      fo.appendChild(box);
      node.appendChild(fo);
    }
    const lines = Math.max(1, display.split('\n').length);
    const lh = asset.lineHeight ?? 1.2;
    const width = asset.width ?? Math.max(asset.fontSize * 6, measureTextRun(display, { fontSize: asset.fontSize, fontFamily: asset.fontFamily, bold: !!asset.bold, italic: !!asset.italic, underline: false, fill: asset.fill, letterSpacing: 0 }) + asset.fontSize);
    const align = textAlignOf(asset);
    const x = asset.width !== undefined ? 0 : align === 'center' ? -width / 2 : align === 'right' ? -width : 0;
    fo.setAttribute('x', String(x));
    fo.setAttribute('y', '0');
    fo.setAttribute('width', String(width));
    fo.setAttribute('height', String(Math.max(lines, multiline ? 2 : 1) * asset.fontSize * lh));
    const box = fo.firstElementChild as HTMLInputElement | HTMLTextAreaElement | null;
    if (box && doc.activeElement !== box && box.value !== display) box.value = display;
  }
}

/** Undo `applyTextFields` (the editor leaving preview): typing boxes go, each field shows its
 *  authored text again. */
export function clearTextFields(nodes: Map<string, Element>, fields: Map<string, { object: SceneObject; asset: TextAsset }>): void {
  for (const [renderId, node] of nodes) {
    if (!node.hasAttribute('data-savig-field-text')) continue;
    node.removeAttribute('data-savig-field-text');
    node.querySelector(':scope > foreignObject[data-savig-input]')?.remove();
    const f = fields.get(leafObjectId(renderId));
    const textEl = node.querySelector(':scope > text');
    if (!f || !textEl) continue;
    const holder = node.ownerDocument.createElementNS(SVG_NS, 'g');
    holder.innerHTML = richTextElement(f.asset, undefined, 0, measureTextRun);
    if (holder.firstElementChild) textEl.replaceWith(holder.firstElementChild);
  }
}

// Drag and drop (roadmap 20): pointer position and hit-test bounds, for the player and preview.
export { drawingRoot, objectStageBounds, stagePoint } from './pointer';

/** A script override's transform prefix (roadmap 20): the move, then a rotation and scale about
 *  the pivot. '' when the override changes none of them. Shared by the player and the editor's
 *  preview so both draw overrides identically. */
export function overrideTransformPrefix(o: ObjectOverride): string {
  const parts: string[] = [];
  if (o.dx !== undefined || o.dy !== undefined) parts.push(`translate(${o.dx ?? 0} ${o.dy ?? 0})`);
  const turns = o.rotation !== undefined && o.rotation !== 0;
  const scales = (o.scaleX !== undefined && o.scaleX !== 1) || (o.scaleY !== undefined && o.scaleY !== 1);
  if (turns || scales) {
    const px = o.pivotX ?? 0;
    const py = o.pivotY ?? 0;
    parts.push(`translate(${px} ${py})`);
    if (turns) parts.push(`rotate(${o.rotation})`);
    if (scales) parts.push(`scale(${o.scaleX ?? 1} ${o.scaleY ?? 1})`);
    parts.push(`translate(${-px} ${-py})`);
  }
  return parts.join(' ');
}

const FILL_SHAPES = 'path, rect, ellipse, circle, polygon, polyline, text, tspan, textPath';

/** setFill (roadmap 20): paints every filled shape under a leaf node with `color`, remembering the
 *  original fill in `data-savig-fill` so `restoreFillOverrides` can put it back. */
export function applyFillOverride(node: Element, color: string): void {
  const shapes = [node, ...Array.from(node.querySelectorAll(FILL_SHAPES))];
  for (const el of shapes) {
    if (!el.matches?.(FILL_SHAPES)) continue;
    const fill = el.getAttribute('fill');
    if (fill === 'none') continue;
    if (!el.hasAttribute('data-savig-fill')) el.setAttribute('data-savig-fill', fill ?? '');
    el.setAttribute('fill', color);
  }
}

/** Puts back every fill a script replaced (leaving the preview). */
export function restoreFillOverrides(root: ParentNode): void {
  root.querySelectorAll('[data-savig-fill]').forEach((el) => {
    const fill = el.getAttribute('data-savig-fill');
    if (fill) el.setAttribute('fill', fill);
    else el.removeAttribute('fill');
    el.removeAttribute('data-savig-fill');
  });
}
