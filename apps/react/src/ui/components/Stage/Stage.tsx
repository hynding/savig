import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { bitmapFillTransform, resolveBitmapFill, isRichText, richTextElement, measureTextRun, buildTransform, cameraFrameCorners, cameraTransform, defaultCameraPose, sampleCamera, isBoxAsset, decomposeRegions, filterPrimitives, FILTER_ELEMENT_ATTRS, flattenInstances, fmt, geometryToSvgAttrs, gradientHandlePositions, groupDescendantIds, symmetryGuideLines, followsAnyOf, followsInChain, followerTreeIds, ancestorLinks, groupTransformPrefix, identityCorrespondence, isLockedInTree, isRenderHidden, leafWrapChain, MASK_REGION, maskDefParts, objectKeyframeTimes, objectToWorldPolygon, onionSkinTimes, operandWorldRings, paintRef, pathBounds, pathToD, pathToDRings, resolveAnchor, resolveBooleanRings, resolveTextPath, sampleFilters, sampleObject, sampleTextAnimator, textUnitAttrs, textUnits, sameWrapChain, segmentCubic, shapeLocalBBox, trimToDashAttrs, warpSource, hasWidthProfile, widthStrokeD, hasStrokeBrush, brushSource, brushStrokeDs, stripScale9Cell, scale9Of, scaledStrokeWidth, captionTextAt, defaultCaptionTrack } from '@savig/engine';
import { selectMasterTime } from '@savig/editor-state';
import { projectToCubic } from '@savig/engine/geom/boolean-curves';
import type { Asset, BitmapFill, ImageAsset, CameraPose, FilterPrimitive, Gradient, GradientHandleId, LocalRect, WrapRef, PathData, Project, SceneObject, Transform2D } from '@savig/engine';
import { guideSnapTargets, groupBBox, groupAABB, instanceAABB, entityAABB, isSymbolInstance, multiSelectionAABB, objectAABB, resolveObjectAnchor, nodeSnapVertices, type AABB } from '@savig/interaction';
import { rotateHandleLocal } from '@savig/interaction';
import { TextEditOverlay } from './TextEditOverlay';
import { TextWidthHandle } from './TextWidthHandle';
import type { TextAsset } from '@savig/engine';
import { setStageCursor } from '@savig/interaction';
import { makeStageCoordinates } from '@savig/interaction';
import { usePanZoom } from './usePanZoom';
import { useMarqueeSelect } from './useMarqueeSelect';
import { useDrawTool } from './useDrawTool';
import { BoneOverlay, posedObjects } from './BoneOverlay';
import { ShapeHintOverlay } from './ShapeHintOverlay';
import { WarpOverlay } from './WarpOverlay';
import { PinWarpOverlay } from './PinWarpOverlay';
import { WeightPaintOverlay } from './WeightPaintOverlay';
import { WidthOverlay } from './WidthOverlay';
import { useBrushTool } from './useBrushTool';
import { usePencilTool } from './usePencilTool';
import { useSprayTool } from './useSprayTool';
import { useEraserTool } from './useEraserTool';
import { useLassoTool } from './useLassoTool';
import { useCameraTool } from './useCameraTool';
import { useViewTools } from './useViewTools';
import { useRotate3DDrag } from './useRotate3DDrag';
import { useGradientDrag } from './useGradientDrag';
import { useRotateDrag } from './useRotateDrag';
import { useSkewDrag } from './useSkewDrag';
import { useScaleDrag } from './useScaleDrag';
import { useObjectDrag } from './useObjectDrag';
import { useNodeDrag } from './useNodeDrag';
import { StageRulers } from './StageRulers';
import { type SpacingGuide } from '@savig/interaction';
import { useEditor } from '../../store/store';
import { selectEditablePath, selectEditableRings, selectEditedShapeKeyframe, selectActiveObjects, selectEditProject, selectActiveAssetId, selectActiveSceneCamera, selectTargetFrameLayer, selectActiveSymbolAsset } from '../../store/selectors';
import { frameOnionGhosts } from './frameOnion';
import { isOrderPreserving, unreferencedTargets, linkSegments } from '@savig/interaction';
import { applyFrame } from '../../playback/applyFrame';
import { computeFrame, applyFrameToNodes } from '@savig/runtime/frame';
import { buildDefs } from './buildDefs';
import { dropImageFiles } from './dropImages';
import { importLottieFile } from '../AssetPanel/importLottieFile';
import { importPsdFile } from '../AssetPanel/importPsdFile';
import { openDroppedProject } from '../../fileOps';
import { handleLocalPositions, HANDLE_IDS, type HandleId } from '@savig/interaction';
import {
  scaleHandleLocalPositions,
  oppositeHandle,
  SCALE_HANDLE_IDS,
  SKEW_HANDLE_IDS,
  skewHandleLocalPositions,
  type SkewHandleId,
  type ScaleHandleId,
} from '@savig/interaction';
import { usePathTools } from './usePathTools';
import { nearFirstAnchor, hitTestSegment } from '@savig/interaction';
import { usePreviewSession } from '../../preview/usePreviewSession';
import styles from './Stage.module.css';

const HANDLE_SIZE = 8;
const ROTATE_STALK = 24;
// Skew handles sit this far (screen px) outside each edge midpoint, inside the rotate stalk.
const SKEW_OFFSET = 12;
const ONION_COUNT = 2;
const ONION_OPACITY = [0.55, 0.3];

/** Layer parenting (roadmap 20): the transform a follower's on-canvas handles sit in before its
 *  own, so they line up with where it draws. '' for everything that follows nothing (parity). */
function followPrefix(objects: SceneObject[], obj: SceneObject, time: number, assets: ReadonlyMap<string, Asset>): string {
  return followsInChain(objects, obj) ? `${groupTransformPrefix(objects, obj, time, assets)} ` : '';
}

// A leaf's renderId is "<segment>[/<segment>...]", where each segment may carry a repeater
// "@k" copy suffix (e.g. 'a@2', 'inst/child@1'). The SOURCE object — the one that actually
// lives in proj.objects and owns selection/click routing — is always the FIRST segment with
// its copy suffix stripped: 'a@2' -> 'a', 'inst/child@1' -> 'inst', 'a' -> 'a'.
function sourceObjectId(renderId: string): string {
  // A 9-slice cell suffix ('inst~4', roadmap 13) belongs to the instance segment too.
  return stripScale9Cell(renderId.split('/')[0].replace(/@\d+$/, ''));
}

// Renders a gradient paint definition. Placed AS A SIBLING AFTER the shape inside
// an object <g> (never before — the shape must stay the group's firstElementChild
// so applyFrameToNodes keeps finding it). objectBoundingBox is the SVG default, so
// no gradientUnits attribute is emitted (matches the export's gradientToSvg).
function GradientEl({ id, g }: { id: string; g: Gradient }) {
  const stops = g.stops.map((s, i) => (
    <stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity ?? 1} />
  ));
  return g.type === 'linear' ? (
    <linearGradient id={id} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}>
      {stops}
    </linearGradient>
  ) : (
    <radialGradient id={id} cx={g.cx} cy={g.cy} r={g.r} fx={g.fx} fy={g.fy}>
      {stops}
    </radialGradient>
  );
}

// A bitmap fill's tiling <pattern> (roadmap 18); same markup as the export's bitmapFillToSvg.
function BitmapPatternEl({ id, fill, image }: { id: string; fill: BitmapFill; image: ImageAsset }) {
  const tf = bitmapFillTransform(fill);
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width={image.width} height={image.height} patternTransform={tf || undefined}>
      <image
        href={image.dataUrl}
        width={image.width}
        height={image.height}
        preserveAspectRatio="none"
        imageRendering={image.smoothing === false ? 'pixelated' : undefined}
      />
    </pattern>
  );
}

// Filters (spec 2026-11-13-filters): SVG attribute names React knows only in camelCase. Every
// other primitive attribute (stdDeviation, in, in2, result, dx, dy, values, slope, …) passes as is.
const FILTER_REACT_PROP: Record<string, string> = {
  'flood-color': 'floodColor',
  'flood-opacity': 'floodOpacity',
  'color-interpolation-filters': 'colorInterpolationFilters',
};
const filterProps = (attrs: Record<string, string>) =>
  Object.fromEntries(Object.entries(attrs).map(([k, v]) => [FILTER_REACT_PROP[k] ?? k, v]));
function FilterPrimEls({ prims }: { prims: FilterPrimitive[] }): React.ReactElement {
  return (
    <>
      {prims.map((p, i) =>
        React.createElement(p.tag, { key: i, ...filterProps(p.attrs) }, p.children ? <FilterPrimEls prims={p.children} /> : null),
      )}
    </>
  );
}

// Renders a tint overlay filter for a tinted symbol instance (slice 47f), matching
// the GradientEl precedent above: real JSX elements so `color`/`amount` — which
// originate from SceneObject.tint (types.ts:191) and are NOT runtime-validated, so a
// crafted .savig can carry arbitrary strings — are escaped as attribute values by
// React, never concatenated into markup (this used to be a string-built <filter>
// fed to dangerouslySetInnerHTML, an XSS hole; see the security-review note this
// commit closes).
function TintFilterEl({ id, color, amount }: { id: string; color: string; amount: number }) {
  return (
    <filter id={id} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
      <feFlood floodColor={color} floodOpacity={amount} result="flood" />
      <feComposite in="flood" in2="SourceGraphic" operator="in" result="tintLayer" />
      <feBlend in="SourceGraphic" in2="tintLayer" mode="multiply" />
    </filter>
  );
}

// Renders a clip path for a clipping symbol instance (slice 47e); same escaping
// rationale as TintFilterEl above — `transform` is engine-derived (buildTransform's
// numeric-only output today) but is treated as untrusted at this render boundary
// regardless, for defense in depth.
function ClipPathEl({ id, width, height, transform, rectRef }: { id: string; width: number; height: number; transform?: string; rectRef?: React.Ref<SVGRectElement> }) {
  return (
    <clipPath id={id} clipPathUnits="userSpaceOnUse">
      <rect x={0} y={0} width={fmt(width)} height={fmt(height)} transform={transform} ref={rectRef} data-savig-object={rectRef ? id : undefined} />
    </clipPath>
  );
}

// Screen-space pick radius (px) for closing the pen and grabbing nodes/handles;
// divided by zoom at the call site to keep a constant on-screen tolerance.
const CLOSE_TOL = 8;
const CORR_KF_EPS = 1e-6;

/** A text object's content: plain, or one tspan per unit when it has a per-character animator
 *  (spec 2026-11-16-text-animator), posed at `time` with the same attrs applyFrameToNodes writes. */
function textBody(o: SceneObject, content: string, time: number): React.ReactNode {
  if (!o.textAnimator) return content;
  const units = textUnits(content, o.textAnimator.by);
  const attrs = textUnitAttrs(sampleTextAnimator(o.textAnimator, content, time));
  return units.map((u, i) => (
    <tspan key={i} data-savig-unit={i} dx={attrs[i].dx} dy={attrs[i].dy} rotate={attrs[i].rotate} fillOpacity={attrs[i].opacity} strokeOpacity={attrs[i].opacity}>
      {u}
    </tspan>
  ));
}

/** Stage-wide snap targets (the artboard, plus the ruler guides at the root Stage while they
 *  show; spec 2026-11-19-rulers-guides) for every move/scale/node snap. */
function stageFrameTargets(proj: Project): AABB[] {
  const s = useEditor.getState();
  const out: AABB[] = [{ minX: 0, minY: 0, maxX: proj.meta.width, maxY: proj.meta.height }];
  if (s.guidesVisible && selectActiveAssetId(s) === null) out.push(...guideSnapTargets(s.history.present.guides));
  return out;
}

export function Stage({ nodes }: { nodes: Map<string, SVGGraphicsElement> }) {
  // In symbol edit mode the Stage renders the ACTIVE scene (the symbol's objects); at root it's
  // the real project. selectActiveObjects returns a stable ref, so this memo is stable (47 edit-mode).
  const present = useEditor((s) => s.history.present);
  const activeObjects = useEditor((s) => selectActiveObjects(s));
  const sceneCamera = useEditor((s) => selectActiveSceneCamera(s));
  const project = useMemo(
    () => (activeObjects === present.objects ? present : { ...present, objects: activeObjects, camera: sceneCamera, scenes: undefined }),
    [present, activeObjects, sceneCamera],
  );
  const time = useEditor((s) => s.time);
  const selectedId = useEditor((s) => s.selectedObjectId);
  const selectedIds = useEditor((s) => s.selectedObjectIds);
  const zoom = useEditor((s) => s.zoom);
  const textEdit = useEditor((s) => s.textEdit);
  const onionSkin = useEditor((s) => s.onionSkin);
  const targetFrameLayer = useEditor(selectTargetFrameLayer);
  const gridEnabled = useEditor((s) => s.gridEnabled);
  const gridSize = useEditor((s) => s.gridSize);
  const frameEnabled = useEditor((s) => s.frameEnabled);
  // 9-slice scaling (roadmap 13): editing inside a 9-slice symbol shows its grid guides.
  const editedSymbol = useEditor(selectActiveSymbolAsset);
  const editedGrid = editedSymbol ? scale9Of(editedSymbol) : undefined;
  const rulersVisible = useEditor((s) => s.rulersVisible);
  const pan = useEditor((s) => s.pan);
  const activeTool = useEditor((s) => s.activeTool);
  const warpMode = useEditor((s) => s.warpMode);
  const weightPaint = useEditor((s) => s.weightPaint);
  const selectedNodeIndex = useEditor((s) => s.selectedNodeIndex);
  const selectedNodeRing = useEditor((s) => s.selectedNodeRing);
  const correspondenceEditing = useEditor((s) => s.correspondenceEditing);
  const selectedShapeKeyframe = useEditor((s) => s.selectedShapeKeyframe);
  const activeAssetId = useEditor(selectActiveAssetId);
  const shapeBuilder = useEditor((s) => s.shapeBuilder);
  // M9 interactivity: interactive-preview mode. Gates every editing-gesture entry point below
  // (onBackgroundPointerDown/onObjectPointerDown/the handle pointer-downs) and mounts the one
  // session-bridge hook that drives click/hover/key behaviors + the override paint pass instead.
  const previewMode = useEditor((s) => s.previewMode);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const getSvgRoot = useCallback(() => svgRef.current, []);
  const getPreviewNodes = useCallback(() => nodes, [nodes]);
  usePreviewSession(getSvgRoot, getPreviewNodes);

  // Live-boolean operand ghosts (slice 3c): when a live boolean — or one of its operands — is
  // selected at the root scene, surface each operand's world outline on canvas so it can be seen and
  // clicked (operands are otherwise render-hidden via flattenInstances `consumed`). Re-derives per
  // frame so ghosts track animated operands.
  const operandGhosts = useMemo(() => {
    // Defensive: canShapeBuilder already excludes booleans/operands from the ids frozen at ENTRY,
    // but a selection change that doesn't route through this component's pointer handlers (e.g. a
    // Layers-panel click) can still land `selectedObjectId` on an unrelated boolean operand while
    // the mode stays active (selection isn't re-validated after entry). Keep the surface locally
    // inert regardless, so the mode's own region overlay is never sharing the canvas with ghosts.
    if (shapeBuilder) return [];
    if (activeAssetId !== null || !selectedId) return [];
    const byId = new Map(project.objects.map((o) => [o.id, o] as const));
    const sel = byId.get(selectedId);
    if (!sel) return [];
    const activeBool = sel.boolean
      ? sel
      : project.objects.find((o) => o.boolean?.operandIds.includes(selectedId));
    if (!activeBool?.boolean) return [];
    return activeBool.boolean.operandIds.flatMap((id) => {
      const op = byId.get(id);
      if (!op) return [];
      const rings = operandWorldRings(project, op, time);
      if (rings.length === 0) return [];
      return [{ id, boolId: activeBool.id, d: pathToDRings(rings[0], rings.slice(1)) }];
    });
  }, [project, time, selectedId, activeAssetId, shapeBuilder]);

  // Mask ghosts (mask layers, spec 2026-11-13): a mask is never drawn, so each visible mask in the
  // active scene gets a dashed, clickable outline at its current-frame world geometry — select it,
  // and drag it like any object (the reveal follows live). Vector/group masks only; an svg/text/
  // symbol mask has no cheap outline and is selected from the Layers panel instead.
  const maskGhosts = useMemo(() => {
    const byId = new Map(project.objects.map((o) => [o.id, o] as const));
    return project.objects.flatMap((o) => {
      if (!o.isMask || isRenderHidden(o, byId)) return [];
      const rings = operandWorldRings(project, o, time);
      if (rings.length === 0) return [];
      return [{ id: o.id, d: pathToDRings(rings[0], rings.slice(1)) }];
    });
  }, [project, time]);

  // Shape Builder overlay regions (art-tools #7 Task 3): decompose the frozen operands' world
  // polygons into the planar arrangement's atomic, clickable regions. Ids that no longer resolve
  // (e.g. post-undo staleness — the frozen `shapeBuilder.ids` snapshot isn't part of undo history)
  // are skipped rather than throwing, so the overlay degrades gracefully instead of crashing.
  // Keyed on [project, shapeBuilder, time]: `project` changes identity on every commit (correct
  // invalidation for merge/punch and any other edit), `shapeBuilder` for enter/exit/id-splicing,
  // `time` because objectToWorldPolygon samples animated operands at the playhead.
  // Frozen operands whose world polygon can actually change over time (own transform
  // tracks, or a motion path) — decomposeRegions is 2^N-1 clips (up to 63 at the N<=6 cap),
  // memoized per the comment above; recomputing it on EVERY scrub tick is wasted work when
  // every operand is static. `animated` gates the memo's time-dependency below.
  const shapeBuilderAnimated = useMemo(() => {
    if (!shapeBuilder) return false;
    const byId = new Map(project.objects.map((o) => [o.id, o] as const));
    return shapeBuilder.ids.some((id) => {
      const o = byId.get(id);
      if (!o) return false;
      const hasTransformTrack = Object.values(o.tracks).some((track) => (track?.length ?? 0) > 0);
      const hasMotionPath = (o.motionPath?.progress.length ?? 0) > 0; // matches sample.ts's own progress-length gate
      return hasTransformTrack || hasMotionPath;
    });
  }, [project, shapeBuilder]);

  const shapeBuilderRegions = useMemo(() => {
    if (!shapeBuilder) return [];
    const byId = new Map(project.objects.map((o) => [o.id, o] as const));
    const resolved: { id: string; obj: SceneObject }[] = [];
    for (const id of shapeBuilder.ids) {
      const obj = byId.get(id);
      if (obj) resolved.push({ id, obj });
    }
    // Static operands sample identically at any time, so pin the sample time to 0 for them —
    // avoids invalidating/recomputing this memo (and its up-to-63 planar-arrangement clips) on
    // every playhead tick when nothing in the frozen set is actually animated (see
    // `shapeBuilderAnimated` above; this dep list uses that flag, not raw `time`).
    const sampleTime = shapeBuilderAnimated ? time : 0;
    const polys = resolved.map((r) => objectToWorldPolygon(project, r.obj, sampleTime));
    const keepIdx = polys.map((p, i) => (p.length > 0 ? i : -1)).filter((i) => i >= 0);
    if (keepIdx.length === 0) return [];
    const keptPolys = keepIdx.map((i) => polys[i]);
    const keptIds = keepIdx.map((i) => resolved[i].id);
    return decomposeRegions(keptPolys).map((region) => ({
      rings: region.rings,
      d: pathToDRings(region.rings[0], region.rings.slice(1)),
      contributorObjectIds: region.contributors.map((c) => keptIds[c]),
    }));
  }, [project, shapeBuilder, shapeBuilderAnimated, shapeBuilderAnimated ? time : 0]);

  // Hover emphasis for the Shape Builder overlay (React-state precedent: onion-skin ghosts use
  // the same "index into a derived-per-render array" pattern, not per-frame imperative refs).
  // Reset whenever `shapeBuilder` changes identity (enter/exit/merge/punch all mint a fresh
  // object) so a stale index from a since-shrunk region list never lingers.
  const [hoveredRegionIndex, setHoveredRegionIndex] = useState<number | null>(null);
  useEffect(() => setHoveredRegionIndex(null), [shapeBuilder]);

  const pathTools = usePathTools();
  const pathToolsRef = useRef(pathTools);
  pathToolsRef.current = pathTools;

  // Box assets drawn by root objects AND by objects inside symbols: a symbol instance's leaves
  // <use> their assets too (a bitmap or SVG that only lives inside a symbol needs its def).
  const usedIds = useMemo(() => {
    const ids = new Set(project.objects.map((o) => o.assetId));
    for (const a of project.assets) if (a.kind === 'symbol') for (const o of a.objects) ids.add(o.assetId);
    return Array.from(ids).sort();
  }, [project.objects, project.assets]);
  const defs = useMemo(() => buildDefs(project.assets, usedIds), [project.assets, usedIds]);
  const assetsById = useMemo(
    () => new Map(project.assets.map((a) => [a.id, a] as const)),
    [project.assets],
  );
  // Effective-lock topology: an object is inert for editing if it OR an ancestor group is
  // locked (lock cascade). Used by every interaction gate below.
  const lockById = useMemo(
    () => new Map(project.objects.map((o) => [o.id, o] as const)),
    [project.objects],
  );
  // The drawable skeleton: flattenInstances expands symbol instances into composite-id leaves
  // (renderId == object id for a non-instanced object, so non-symbol scenes are unchanged). Each
  // leaf gets a DOM node keyed by renderId so the imperative painter (applyFrame, keyed by the
  // same renderId) finds it. Instances are atomic in 47a — pointer/selection routes to the
  // top-level ancestor (renderId before the first '/'); bbox handles for instances land in 47b.
  const renderLeaves = useMemo(() => flattenInstances(project, time, { guides: true }), [project, time]);

  // Tint filter defs for tinted symbol instances (slice 47f). Collect unique tintIds from
  // renderLeaves and emit one TintFilterEl JSX element per instance. Same rationale as clipEls.
  const tintEls = useMemo(() => {
    const seen = new Set<string>();
    const els: React.ReactNode[] = [];
    for (const leaf of renderLeaves) {
      if (leaf.tintId && !seen.has(leaf.tintId)) {
        seen.add(leaf.tintId);
        els.push(<TintFilterEl key={leaf.tintId} id={leaf.tintId} color={leaf.tintColor!} amount={leaf.tintAmount!} />);
      }
    }
    return els;
  }, [renderLeaves]);

  // Symmetry brush (roadmap 20): the mirror line / spokes and centre while the Brush is active.
  const brushSymmetry = useEditor((st) => st.brushSymmetry);
  const symmetryGuides = useMemo(() => {
    if (activeTool !== 'brush' || brushSymmetry.mode === 'off') return null;
    const { width, height } = project.meta;
    const opts = { mode: brushSymmetry.mode, copies: brushSymmetry.copies, angle: brushSymmetry.angle, cx: brushSymmetry.cx ?? width / 2, cy: brushSymmetry.cy ?? height / 2 };
    return { lines: symmetryGuideLines(opts, width, height), cx: opts.cx, cy: opts.cy };
  }, [activeTool, brushSymmetry, project.meta]);

  // The currently-selected vector object plus its resolved render data, used to
  // draw the resize-handle overlay in the object's local space.
  const selectedVector = useMemo(() => {
    if (activeTool !== 'select') return null; // resize handles are a select-tool-only overlay (mirrors selectedRotatable/selectedScalable)
    if (!selectedId || selectedIds.length !== 1) return null; // group handles take over for >1
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    // Paths are move-only under the select tool: no bbox-resize overlay (their
    // geometry is edited via the node tool). Only rect/ellipse get resize handles.
    if (!obj || obj.hidden || isLockedInTree(obj, lockById) || !asset || asset.kind !== 'vector' || asset.shapeType === 'path') return null;
    const state = sampleObject(obj, time);
    const g = state.geometry ?? {};
    const width = asset.shapeType === 'ellipse' ? 2 * (g.radiusX ?? 0) : g.width ?? 0;
    const height = asset.shapeType === 'ellipse' ? 2 * (g.radiusY ?? 0) : g.height ?? 0;
    const anchor = resolveAnchor(obj, state, asset.shapeType);
    return { obj, shapeType: asset.shapeType, state, width, height, transform: followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchor.anchorX, anchor.anchorY) };
  }, [activeTool, selectedId, selectedIds, project.objects, assetsById, lockById, time]);

  // The selected vector object's gradient + the bbox/transform needed to draw the
  // on-canvas handle overlay (select tool only). Edits fill gradient if present,
  // else stroke; reflects the SAMPLED gradient at the playhead.
  const selectedGradient = useMemo(() => {
    if (activeTool !== 'select' || !selectedId || selectedIds.length !== 1) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    if (!obj || obj.hidden || isLockedInTree(obj, lockById) || !asset || asset.kind !== 'vector') return null;
    const state = sampleObject(obj, time, asset.kind === 'vector' ? asset.primitive : undefined);
    const fillG = state.fillGradient ?? asset.style.fillGradient;
    const strokeG = state.strokeGradient ?? asset.style.strokeGradient;
    const property: 'fill' | 'stroke' | null = fillG ? 'fill' : strokeG ? 'stroke' : null;
    if (!property) return null;
    const gradient = (property === 'fill' ? fillG : strokeG)!;
    const sampledPath =
      asset.shapeType === 'path' ? state.path ?? asset.path ?? { nodes: [], closed: false } : undefined;
    const bbox: LocalRect = shapeLocalBBox(asset.shapeType, state.geometry ?? {}, sampledPath);
    const anchor = resolveAnchor(obj, state, asset.shapeType, sampledPath ? pathBounds(sampledPath) : undefined);
    const transform = followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchor.anchorX, anchor.anchorY);
    return { obj, property, gradient, bbox, transform };
  }, [activeTool, selectedId, selectedIds, project.objects, assetsById, lockById, time]);

  // The selected vector object's bbox + anchor + transform for the rotate-handle
  // overlay (select tool only). Covers rect/ellipse AND path (unlike selectedVector).
  const selectedRotatable = useMemo(() => {
    // The 3D Rotation tool (spec 2026-11-18-3d-rotation) shows its axes on the same selection.
    if ((activeTool !== 'select' && activeTool !== 'rotate3d') || !selectedId || selectedIds.length !== 1) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    if (!obj || obj.hidden || isLockedInTree(obj, lockById) || !asset) return null;
    const state = sampleObject(obj, time, asset.kind === 'vector' ? asset.primitive : undefined);
    let bbox: LocalRect;
    let anchorX: number;
    let anchorY: number;
    if (asset.kind === 'vector') {
      const sampledPath =
        asset.shapeType === 'path' ? state.path ?? asset.path ?? { nodes: [], closed: false } : undefined;
      bbox = shapeLocalBBox(asset.shapeType, state.geometry ?? {}, sampledPath);
      const pathBox = sampledPath ? pathBounds(sampledPath) : undefined;
      const anchor = resolveAnchor(obj, state, asset.shapeType, pathBox);
      anchorX = anchor.anchorX;
      anchorY = anchor.anchorY;
    } else if (isBoxAsset(asset)) {
      // An imported-SVG (or bitmap) object's local box is its intrinsic size; its anchor is absolute
      // (addObject seeds anchorX/Y = width/2,height/2 with no 'fraction' anchorMode), so
      // resolveAnchor returns (obj.anchorX, obj.anchorY) directly — shapeType is irrelevant.
      bbox = { x: 0, y: 0, width: asset.width, height: asset.height };
      const anchor = resolveAnchor(obj, state, undefined);
      anchorX = anchor.anchorX;
      anchorY = anchor.anchorY;
    } else if (asset.kind === 'text') {
      // Transform-scale ruling: text rotates via the standard rotation track like any object.
      // Bbox comes from the shared resolver (measured glyphs when available, else estimate).
      const resolved = resolveObjectAnchor(obj, asset, state)!;
      bbox = resolved.bbox;
      anchorX = resolved.anchorX;
      anchorY = resolved.anchorY;
    } else {
      return null; // audio etc. — no rotate handle
    }
    const transform = followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchorX, anchorY);
    return { obj, state, bbox, anchorX, anchorY, transform };
  }, [activeTool, selectedId, selectedIds, project.objects, assetsById, lockById, time]);

  // Distort / Envelope (spec 2026-11-18-skew-distort): the selected drawing's outline + box in its
  // own coordinates, and its transform, while a warp mode is on. Replaces the other handles.
  const selectedWarp = useMemo(() => {
    if (!warpMode || activeTool !== 'select' || !selectedId || selectedIds.length !== 1) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    if (!obj || obj.hidden || obj.isGroup || isLockedInTree(obj, lockById) || asset?.kind !== 'vector') return null;
    const src = warpSource(obj, asset, time);
    if (src.path.nodes.length < 2) return null;
    const state = sampleObject(obj, time, asset.primitive);
    const pathBox = asset.shapeType === 'path' ? src.box : undefined;
    const { anchorX, anchorY } = resolveAnchor(obj, state, asset.shapeType, pathBox);
    return { mode: warpMode, obj, src, transform: followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchorX, anchorY) };
  }, [warpMode, activeTool, selectedId, selectedIds, project.objects, assetsById, lockById, time]);

  // Painted weights (roadmap 18): the selected skinned drawing's rest outline, transform and bone.
  const selectedWeights = useMemo(() => {
    if (!weightPaint || activeTool !== 'select' || !selectedId || selectedIds.length !== 1) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    if (!obj?.skin || obj.hidden || asset?.kind !== 'vector' || asset.shapeType !== 'path' || !asset.path) return null;
    const boneIndex = obj.skin.bones.indexOf(weightPaint.boneId);
    if (boneIndex < 0) return null;
    const state = sampleObject(obj, time, asset.primitive);
    const { anchorX, anchorY } = resolveAnchor(obj, state, 'path', pathBounds(asset.path));
    return { obj, path: asset.path, boneIndex, transform: followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchorX, anchorY) };
  }, [weightPaint, activeTool, selectedId, selectedIds, project.objects, assetsById, time]);

  // Width tool (spec 2026-11-18-variable-width): the selected stroked drawing's centreline (rect /
  // ellipse outlines included, they become paths on commit) in its own coordinates.
  const selectedWidth = useMemo(() => {
    if (activeTool !== 'width' || !selectedId || selectedIds.length !== 1) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    if (!obj || obj.hidden || obj.isGroup || obj.boolean || obj.skin || isLockedInTree(obj, lockById) || asset?.kind !== 'vector') return null;
    if (asset.style.stroke === 'none' || asset.style.strokeWidth <= 0) return null;
    const src = warpSource(obj, asset, time);
    if (src.path.nodes.length < 2) return null;
    const state = sampleObject(obj, time, asset.primitive);
    const pathBox = asset.shapeType === 'path' ? src.box : undefined;
    const { anchorX, anchorY } = resolveAnchor(obj, state, asset.shapeType, pathBox);
    return { path: src.path, style: asset.style, transform: followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchorX, anchorY) };
  }, [activeTool, selectedId, selectedIds, project.objects, assetsById, lockById, time]);

  // Path & imported-SVG objects get on-canvas SCALE handles (Transform2D.scaleX/scaleY).
  // Rect/ellipse use the geometry-resize overlay (selectedVector) instead — mutually exclusive.
  const selectedScalable = useMemo(() => {
    if (activeTool !== 'select' || !selectedId || selectedIds.length !== 1) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    if (!obj || obj.hidden || isLockedInTree(obj, lockById) || !asset) return null;
    const state = sampleObject(obj, time, asset.kind === 'vector' ? asset.primitive : undefined);
    let bbox: LocalRect;
    let anchorX: number;
    let anchorY: number;
    if (asset.kind === 'vector' && asset.shapeType === 'path') {
      const sampledPath = state.path ?? asset.path ?? { nodes: [], closed: false };
      bbox = shapeLocalBBox('path', state.geometry ?? {}, sampledPath);
      const anchor = resolveAnchor(obj, state, 'path', pathBounds(sampledPath));
      anchorX = anchor.anchorX;
      anchorY = anchor.anchorY;
    } else if (isBoxAsset(asset)) {
      bbox = { x: 0, y: 0, width: asset.width, height: asset.height };
      const anchor = resolveAnchor(obj, state, undefined);
      anchorX = anchor.anchorX;
      anchorY = anchor.anchorY;
    } else if (asset.kind === 'text') {
      // Transform-scale ruling: the corner/edge handles drive scaleX/scaleY tracks — fontSize
      // is never touched by a drag (it stays an explicit Inspector property). Bbox from the
      // shared resolver (measured glyphs when available, else estimate).
      const resolved = resolveObjectAnchor(obj, asset, state)!;
      bbox = resolved.bbox;
      anchorX = resolved.anchorX;
      anchorY = resolved.anchorY;
    } else {
      return null; // rect/ellipse (resize) and audio
    }
    const transform = followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchorX, anchorY);
    return { obj, state, bbox, anchorX, anchorY, transform };
  }, [activeTool, selectedId, selectedIds, project.objects, assetsById, lockById, time]);

  // The group bounding box (union of the selected objects' AABBs) for the multi-select
  // scale handles (slice 40). Only for a >1 selection; single objects use their own handles.
  const groupBounds = useMemo(() => {
    // Shape Builder mode leaves the live selection untouched (so the frozen operands stay
    // highlighted), but its own scale/rotate handles route through onGroupHandlePointerDown /
    // onGroupRotatePointerDown directly — NOT through onObjectPointerDown/onBackgroundPointerDown
    // — so they'd otherwise sit on top of the region overlay unaffected by its pointer-routing
    // early-exits. Suppressing them here keeps the mode's gesture surface exclusive.
    if (shapeBuilder) return null;
    if (activeTool !== 'select') return null;
    // A single selected GROUP container shows the bbox handles too (slice 45b) — its bbox is
    // the children union mapped through the group transform.
    if (selectedIds.length === 1) {
      const only = project.objects.find((o) => o.id === selectedIds[0]);
      if (!only) return null;
      // A single GROUP or a single symbol INSTANCE (both node-less containers) shows the bbox
      // handles; its box is the children/scene union mapped through the container transform (47b).
      if (only.isGroup) return groupAABB(only, project.objects, project.assets, time);
      if (isSymbolInstance(only, project.assets)) return instanceAABB(only, project.assets, time);
      return null;
    }
    if (selectedIds.length <= 1) return null;
    return multiSelectionAABB(selectedIds, project.objects, project.assets, time);
  }, [shapeBuilder, activeTool, selectedIds, project.objects, project.assets, time]);

  // Onion-skin ghosts: the selected vector object sampled at its neighbouring
  // keyframe times. Editor-only chrome; null when off / no selection / no ghosts.
  const onionGhosts = useMemo(() => {
    // A targeted frame-by-frame layer swaps in whole-drawing ghosts (frameGhosts below).
    if (!onionSkin || !selectedId || targetFrameLayer) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    const asset = obj ? assetsById.get(obj.assetId) : undefined;
    if (!obj || obj.hidden || isLockedInTree(obj, lockById) || !asset || asset.kind !== 'vector') return null;
    const { before, after } = onionSkinTimes(objectKeyframeTimes(obj), time, ONION_COUNT);
    if (before.length === 0 && after.length === 0) return null;
    return { obj, asset, before, after };
  }, [onionSkin, selectedId, project.objects, assetsById, lockById, time, targetFrameLayer]);

  // Frame-by-frame onion skin (slice 4): with a frame layer targeted, ghost the whole drawings
  // of the neighbouring keys (blank keys skipped), each at its own key's start time. Hidden or
  // locked layers get none, matching the single-object mode above.
  const frameGhosts = useMemo(() => {
    if (!onionSkin || !targetFrameLayer || targetFrameLayer.hidden || isLockedInTree(targetFrameLayer, lockById)) return null;
    const ghosts = frameOnionGhosts(project, targetFrameLayer, time, ONION_COUNT).filter((g) => g.shapes.length > 0);
    return ghosts.length > 0 ? ghosts : null;
  }, [onionSkin, targetFrameLayer, lockById, project, time]);

  // The selected path's node overlay (node AND scissors tools — scissors reuses the same
  // object-local overlay group so clientToObjectLocal's CTM lookup has something to read;
  // it also doubles as a visual aid for landing a cut precisely on a segment): the path
  // data to draw (the in-progress drag preview when present, else the committed path) plus
  // the object transform so the overlay sits in the object's local space.
  const selectedPath = useMemo(() => {
    // Shape Builder mode leaves the live selection (and hence `selectedId`, its LAST member)
    // untouched, so a leftover 'node'/'scissors' tool (e.g. the tool addVectorPath itself
    // switches to post-draw) would otherwise still show this overlay's own directly-wired node
    // drag handles UNDER the region overlay — suppress it while the mode owns the gesture surface.
    if (shapeBuilder) return null;
    if ((activeTool !== 'node' && activeTool !== 'scissors') || !selectedId) return null;
    const obj = project.objects.find((o) => o.id === selectedId);
    if (!obj || obj.hidden || isLockedInTree(obj, lockById)) return null;
    // The shared resolver: sampled morph shape at the playhead, else the base.
    const base = selectEditablePath(useEditor.getState());
    if (!base) return null;
    // All editable rings (0 = primary, k = compoundRings[k-1]); the in-progress drag
    // preview (pathTools.working) is substituted into its ring only. `path`/`transform`
    // stay anchored to the PRIMARY ring so dragging a hole node never shifts the frame.
    const w = pathTools.working; // { ring, path } | null
    const committed = selectEditableRings(useEditor.getState());
    const rings = committed.map((p, i) => (w && w.ring === i ? w.path : p));
    const path = rings[0] ?? base; // rings[0] always defined here (committed >= 1 when base non-null)
    const state = sampleObject(obj, time);
    const anchor = resolveAnchor(obj, state, 'path', pathBounds(base));
    return { obj, path, rings, transform: followPrefix(project.objects, obj, time, assetsById) + buildTransform(state, anchor.anchorX, anchor.anchorY) };
  }, [shapeBuilder, activeTool, selectedId, project.objects, assetsById, lockById, time, pathTools.working]);

  // Per-node easings of the keyframe at the playhead — drives the node-overlay markers.
  const editedNodeEasings = selectEditedShapeKeyframe(useEditor.getState())?.kf.nodeEasings;

  // Correspondence edit overlay: both bracketing keyframes (from-selected) ghosted in the
  // same object-local space as the node overlay, with node→node links, grow-from-point
  // markers for unreferenced B nodes, and a crossing (non-order-preserving) warning flag.
  let corrOverlay: {
    transform: string;
    from: PathData;
    to: PathData;
    crossing: boolean;
    grow: number[];
    links: ReturnType<typeof linkSegments>;
  } | null = null;
  if (correspondenceEditing && selectedPath && selectedShapeKeyframe) {
    const o = project.objects.find((ob) => ob.id === selectedShapeKeyframe.objectId);
    const track = o?.shapeTrack;
    const idx = track
      ? track.findIndex((k) => Math.abs(k.time - selectedShapeKeyframe.time) < CORR_KF_EPS)
      : -1;
    if (track && idx >= 0 && idx < track.length - 1 && (track[idx].morph ?? 'corresponded') === 'corresponded') {
      const from = track[idx].path;
      const to = track[idx + 1].path;
      const map = track[idx].correspondence ?? identityCorrespondence(from.nodes.length, to.nodes.length);
      corrOverlay = {
        transform: selectedPath.transform,
        from,
        to,
        crossing: !isOrderPreserving(map, to.nodes.length, to.closed),
        grow: unreferencedTargets(map, to.nodes.length),
        links: linkSegments(from, to, map),
      };
    }
  }

  // Camera tool (spec 2026-11-18-camera-tool): the Stage looks through the active view's camera
  // (root or scene; never inside a symbol) while the camera tool is on, and in preview. Elsewhere a
  // dashed frame shows what the camera sees.
  const cameraTool = useCameraTool(project.meta.width, project.meta.height);
  const cameraScope = activeAssetId === null;
  const cameraPose: CameraPose =
    cameraTool.draft ??
    (project.camera ? sampleCamera(project.camera, time) : defaultCameraPose(project.meta.width, project.meta.height));
  const cameraView = cameraScope && (activeTool === 'camera' || (previewMode && !!project.camera));
  // Imperatively paint the current frame whenever doc/time changes (paused path). The button
  // state previewed while editing a button symbol repaints too.
  const buttonPreviewState = useEditor((s) => s.buttonPreviewState);
  const multiFrame = useEditor((s) => s.multiFrame); // Edit Multiple Frames repaints on range change
  // Camera depth (roadmap 16): while a camera gesture is live, depth layers parallax with the
  // draft pose, so the painter sees the draft as the camera.
  const cameraDraft = cameraView ? cameraTool.draft : null;
  const paintProject = useMemo(
    () => (cameraDraft ? { ...project, camera: { base: cameraDraft, tracks: {} } } : project),
    [project, cameraDraft],
  );
  useEffect(() => {
    applyFrame(nodes, paintProject, time);
  }, [paintProject, time, nodes, buttonPreviewState, multiFrame, cameraView]);

  // Correspondence link-drag drop resolution. In a real browser the button-held pointerup
  // does not reliably dispatch on the B-node element (pointer target/capture semantics), so
  // resolve the drop target window-side via elementFromPoint. The per-B-node onPointerUp
  // handler remains for environments where the event does land on the target (jsdom tests);
  // whichever fires first nulls corrDragRef, so the link commits exactly once.
  useEffect(() => {
    const onUp = (e: PointerEvent) => {
      const ai = corrDragRef.current;
      if (ai === null) return;
      corrDragRef.current = null;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const m = /^corr-b-(\d+)$/.exec(el?.getAttribute('data-testid') ?? '');
      if (m) useEditor.getState().setCorrespondenceLink(ai, Number(m[1]));
    };
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  }, []);

  // Cache one ref callback per object id so its identity is stable across
  // renders — otherwise React would null-then-reset the ref every render,
  // briefly dropping the node from the playback map.
  const refCallbacks = useRef(new Map<string, (el: SVGGraphicsElement | null) => void>());
  const register = (id: string) => {
    let cb = refCallbacks.current.get(id);
    if (!cb) {
      cb = (el: SVGGraphicsElement | null) => {
        if (el) nodes.set(id, el);
        else nodes.delete(id);
      };
      refCallbacks.current.set(id, cb);
    }
    return cb;
  };

  // Object filter defs (spec 2026-11-13-filters): one <filter> per unique filter wrap ref, built
  // from the SAME filterPrimitives as the export and registered with the painter (its frame item
  // rebuilds the children during playback). Keyed by the primitive STRUCTURE so a structural
  // change remounts the element instead of diffing children the painter replaced.
  const filterEls = useMemo(() => {
    const seen = new Set<string>();
    const els: React.ReactNode[] = [];
    for (const leaf of renderLeaves) {
      for (const ref of leaf.wrapChain ?? []) {
        if (ref.kind !== 'filter' || seen.has(ref.id)) continue;
        seen.add(ref.id);
        const prims = filterPrimitives(sampleFilters(ref.owner, ref.time));
        const sig = prims.map((p) => p.tag).join(',');
        els.push(
          <filter key={`${ref.id}|${sig}`} id={ref.id} data-savig-object={ref.id} data-testid={`filter-def-${ref.id}`} ref={register(ref.id) as unknown as React.Ref<SVGFilterElement>} {...filterProps(FILTER_ELEMENT_ATTRS)}>
            <FilterPrimEls prims={prims} />
          </filter>,
        );
      }
    }
    return els;
  }, [renderLeaves]);

  // Clip-path defs for clipping symbol instances (slice 47e). Collect unique clipIds from
  // renderLeaves and emit one ClipPathEl JSX element per instance (React escapes attribute
  // values — see the ClipPathEl/TintFilterEl comments above). Rendered into their own <defs>
  // sibling, never dangerouslySetInnerHTML.
  const clipEls = useMemo(() => {
    const seen = new Set<string>();
    const els: React.ReactNode[] = [];
    for (const leaf of renderLeaves) {
      if (leaf.clipId && !seen.has(leaf.clipId)) {
        seen.add(leaf.clipId);
        els.push(
          <ClipPathEl
            key={leaf.clipId}
            id={leaf.clipId}
            width={leaf.clipWidth!}
            height={leaf.clipHeight!}
            transform={leaf.clipTransform}
            // A 9-slice cell clip (roadmap 13) follows the instance's scale during playback.
            rectRef={leaf.clipLive ? (register(leaf.clipId) as unknown as React.Ref<SVGRectElement>) : undefined}
          />,
        );
      }
    }
    return els;
  }, [renderLeaves]);

  const objectDrag = useObjectDrag();
  const panZoom = usePanZoom();
  const contentRef = useRef<SVGGElement | null>(null);
  const viewTools = useViewTools(contentRef, project.meta.width, project.meta.height);
  const viewRotation = useEditor((s) => s.viewRotation);
  // Node-tool anchor dragging + snapping lives in useNodeDrag (owns the grab flag + snap-target
  // refs); the grab is started from onBackgroundPointerDown via beginGrab.
  const nodeDrag = useNodeDrag();
  const overlayGroupRef = useRef<SVGGElement | null>(null);
  // The A-node index whose link is being dragged in correspondence-edit mode; committed
  // on pointer-up over a B node (outside any setState updater, StrictMode-safe).
  const corrDragRef = useRef<number | null>(null);
  const previewRef = useRef<SVGRectElement | null>(null);
  const primitivePreviewRef = useRef<SVGPathElement | null>(null);
  const drawTool = useDrawTool(previewRef, primitivePreviewRef);
  // Freehand brush preview path; the brush stroke samples + commit live in useBrushTool.
  const brushPreviewRef = useRef<SVGPathElement | null>(null);
  const brushTool = useBrushTool(brushPreviewRef);
  // The Pencil (roadmap 16) shares the brush's freehand preview path.
  const pencilTool = usePencilTool(brushPreviewRef);
  // Spray brush preview dots (roadmap 12); the stroke + commit live in useSprayTool.
  const sprayPreviewRef = useRef<SVGGElement | null>(null);
  const sprayTool = useSprayTool(sprayPreviewRef);
  // Eraser sweep preview; the sweep + commit live in useEraserTool.
  const eraserPreviewRef = useRef<SVGPathElement | null>(null);
  const eraserTool = useEraserTool(eraserPreviewRef);
  // Lasso loop preview (spec 2026-11-18-lasso); the loop + commit live in useLassoTool.
  const lassoPreviewRef = useRef<SVGPathElement | null>(null);
  const lassoTool = useLassoTool(lassoPreviewRef);
  const beginCameraDrag = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const p = clientToLocal(e.clientX, e.clientY);
    if (p) cameraTool.begin(p, cameraPose, e.shiftKey);
  };
  const handleGroupRef = useRef<SVGGElement | null>(null);
  // Gradient-handle drag: the live preview gradient (drives re-render) + a ref with
  // the immutable start + latest gradient (commit reads the ref, StrictMode-safe).
  const gradientHandleGroupRef = useRef<SVGGElement | null>(null);
  const { dragState: gradientDrag, onHandlePointerDown: gradientBeginDrag, move: gradientMove, end: gradientEnd } = useGradientDrag(gradientHandleGroupRef);
  const [snapGuides, setSnapGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number } | null>(null);
  // Equal-spacing dimension guides shown during a single-object move drag (empty when none).
  const [spacingGuides, setSpacingGuides] = useState<SpacingGuide[]>([]);
  // Live angle readout shown at the cursor during a rotate drag (content coords); `snapped` flags
  // that the magnetic 45° snap engaged (the readout then highlights). Cleared on pointer-up.
  const [rotateHud, setRotateHud] = useState<{ x: number; y: number; label: string; snapped: boolean } | null>(null);
  const { marquee, beginSelect: beginMarquee, move: marqueeMove, end: endMarquee } = useMarqueeSelect();
  // Scale-handle dragging (group scale + single scale + rect/ellipse resize) lives in useScaleDrag;
  // Rotate-handle dragging (single + group) in useRotateDrag. Each hook owns its interaction
  // refs; the pointer-down handlers below snapshot from the derived memos and call begin*.
  const scaleDrag = useScaleDrag();
  const rotateDrag = useRotateDrag();
  const skewDrag = useSkewDrag();
  // 3D Rotation tool (spec 2026-11-18-3d-rotation): its axis overlay follows the turned object.
  const rotate3dDrag = useRotate3DDrag();
  const rotate3dOverlayRef = useRef<SVGGElement | null>(null);
  /** Press with the 3D Rotation tool on entity `id`: select it and start turning it. Auto-key
   *  gated like every transform handle (a group off auto-key edits its static base). */
  const beginRotate3D = (id: string, e: ReactPointerEvent) => {
    const s = useEditor.getState();
    const proj = selectEditProject(s);
    const obj = proj.objects.find((o) => o.id === id);
    if (!obj || obj.hidden || isLockedInTree(obj, new Map(proj.objects.map((o) => [o.id, o] as const)))) return;
    if (s.selectedObjectId !== id || s.selectedObjectIds.length !== 1) s.selectObject(id);
    if (!s.autoKey && !obj.isGroup) {
      s.pushToast('info', 'Turn on Auto-key to rotate in 3D (the turn is keyed at the playhead).');
      return;
    }
    const asset = proj.assets.find((a) => a.id === obj.assetId);
    const state = sampleObject(obj, s.time, asset?.kind === 'vector' ? asset.primitive : undefined);
    const r = asset ? resolveObjectAnchor(obj, asset, state) : null;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    rotate3dDrag.begin({
      objId: obj.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      anchorX: r ? r.anchorX : obj.anchorX,
      anchorY: r ? r.anchorY : obj.anchorY,
      state,
    });
  };
  const onGradientHandlePointerDown = (id: GradientHandleId, e: ReactPointerEvent) => {
    if (previewMode) return;
    if (!selectedGradient) return;
    gradientBeginDrag(id, e, selectedGradient);
  };
  // Rotate-handle drag: pivot (resolved anchor mapped to screen, captured once at
  // pointer-down, invariant under rotation) + the snapshotted state; commit reads
  // the ref (StrictMode-safe).
  const rotateHandleGroupRef = useRef<SVGGElement | null>(null);
  const onRotateHandlePointerDown = (e: ReactPointerEvent) => {
    if (previewMode) return;
    // Transform editing flows through keyframes (setProperty is autoKey-gated), so the
    // handle rotates only when auto-key is on — consistent with the resize handles.
    if (!selectedRotatable || !useEditor.getState().autoKey) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const group = rotateHandleGroupRef.current;
    const ctm = group?.getScreenCTM();
    const svg = group?.ownerSVGElement;
    if (!group || !ctm || !svg) return;
    // The resolved anchor mapped to screen = the rotation pivot (invariant under rot).
    const p = svg.createSVGPoint();
    p.x = selectedRotatable.anchorX;
    p.y = selectedRotatable.anchorY;
    const pivot = p.matrixTransform(ctm);
    rotateDrag.beginSingle({
      objId: selectedRotatable.obj.id,
      pivot: { x: pivot.x, y: pivot.y },
      start: { x: e.clientX, y: e.clientY },
      startRotation: selectedRotatable.state.rotation,
      anchorX: selectedRotatable.anchorX,
      anchorY: selectedRotatable.anchorY,
      state: selectedRotatable.state,
      last: undefined,
    });
  };
  // Skew-handle drag (spec 2026-11-18-skew-distort): the handles live in the rotate overlay group
  // (same bbox + transform); the controller previews the shear and commits one undo step.
  const onSkewHandlePointerDown = (handle: SkewHandleId, e: ReactPointerEvent) => {
    if (previewMode) return;
    if (!selectedRotatable) return;
    e.stopPropagation(); // claim the gesture even when auto-key is off (no deselect)
    if (!useEditor.getState().autoKey) return; // transform edits flow through keyframes
    (e.target as Element).setPointerCapture?.(e.pointerId);
    skewDrag.begin({
      objId: selectedRotatable.obj.id,
      handle,
      bbox: selectedRotatable.bbox,
      anchorX: selectedRotatable.anchorX,
      anchorY: selectedRotatable.anchorY,
      state: selectedRotatable.state,
    });
  };
  // Scale-handle drag (imported-svg & path): snapshot the start transform; each move
  // maps the pointer to content space and recomputes scale+translation (opposite corner
  // fixed). Commit reads the ref (StrictMode-safe).
  const scaleGroupRef = useRef<SVGGElement | null>(null);
  const onScaleHandlePointerDown = (id: ScaleHandleId, e: ReactPointerEvent) => {
    if (previewMode) return;
    if (!selectedScalable) return;
    // Claim the gesture before the autoKey gate (like the resize handles) so an
    // autoKey-off click on a handle is a clean no-op and does NOT bubble to the
    // background and deselect the object.
    e.stopPropagation();
    if (!useEditor.getState().autoKey) return; // transform edits flow through keyframes
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const corners = scaleHandleLocalPositions(selectedScalable.bbox);
    const proj = selectEditProject(useEditor.getState());
    const t = useEditor.getState().time;
    const scaleTargets: AABB[] = [];
    for (const o of proj.objects) {
      if (o.isGroup || o.id === selectedScalable.obj.id) continue;
      const a = entityAABB(o, proj.objects, proj.assets, t);
      if (a) scaleTargets.push(a);
    }
    scaleTargets.push(...stageFrameTargets(proj));
    scaleDrag.beginScale({
      snapshot: {
        objId: selectedScalable.obj.id,
        state: selectedScalable.state,
        corner: corners[id],
        opposite: corners[oppositeHandle(id)],
        anchorX: selectedScalable.anchorX,
        anchorY: selectedScalable.anchorY,
        startScaleX: selectedScalable.state.scaleX,
        startScaleY: selectedScalable.state.scaleY,
        baseX: selectedScalable.state.x,
        baseY: selectedScalable.state.y,
        rotationDeg: selectedScalable.state.rotation,
        skewX: selectedScalable.state.skewX,
        skewY: selectedScalable.state.skewY,
        rotationX: selectedScalable.state.rotationX,
        rotationY: selectedScalable.state.rotationY,
      },
      targets: scaleTargets,
    });
  };
  // Snapshots everything applyHandleResize needs at drag start (in OLD geometry).
  function snapshotForResize() {
    const sv = selectedVector!;
    return {
      objId: sv.obj.id,
      isEllipse: sv.shapeType === 'ellipse',
      width: sv.width,
      height: sv.height,
      anchorFracX: sv.obj.anchorX,
      anchorFracY: sv.obj.anchorY,
      baseX: sv.state.x,
      baseY: sv.state.y,
      scaleX: sv.state.scaleX,
      scaleY: sv.state.scaleY,
      rotationDeg: sv.state.rotation,
      skewX: sv.state.skewX,
      skewY: sv.state.skewY,
      rotationX: sv.state.rotationX,
      rotationY: sv.state.rotationY,
    };
  }

  const onHandlePointerDown = (handle: HandleId, e: ReactPointerEvent) => {
    if (previewMode) return;
    // Defensive (the selectedVector memo gate above already hides the handles under a non-select
    // tool, so this is normally unreachable): check the tool BEFORE stopPropagation so a stray
    // event still bubbles/behaves like any other non-handle press would.
    if (useEditor.getState().activeTool !== 'select') return;
    e.stopPropagation();
    if (!selectedVector || !useEditor.getState().autoKey) return;
    // Snap targets: every other object's stage AABB + the artboard (same set move/scale-snap uses).
    const proj = selectEditProject(useEditor.getState());
    const t = useEditor.getState().time;
    const targets: AABB[] = [];
    for (const o of proj.objects) {
      if (o.isGroup || o.id === selectedVector.obj.id) continue;
      const a = entityAABB(o, proj.objects, proj.assets, t);
      if (a) targets.push(a);
    }
    targets.push(...stageFrameTargets(proj));
    scaleDrag.beginResize({ handle, snapshot: snapshotForResize(), targets });
  };

  // Maps client (screen) coords to stage-local coords through the content group's
  // CTM, so draw/handle math accounts for viewBox scaling, pan, and zoom.
  // Coordinate-space conversions (./stageCoords): client↔content and client/stage↔object-local
  // via live SVG CTMs. Recreated each render like the inline closures they replaced.
  const { clientToLocal, clientToObjectLocal, stageToObjectLocal, clientScale } = makeStageCoordinates(contentRef, overlayGroupRef);


  const onBackgroundPointerDown = (e: ReactPointerEvent) => {
    if (previewMode) return;
    const s = useEditor.getState();
    if (panZoom.beginPan(e)) return;
    if (s.shapeBuilder) {
      // Shape Builder mode: region overlay paths own their own presses (stopPropagation on
      // each `<path>`) — an empty-canvas press here has nothing to do (no marquee, no
      // deselect) so tools/marquee/drags underneath stay inert while the mode is active.
      return;
    }
    if (s.activeTool === 'eyedropper') {
      // One-shot: an empty-canvas press has no source object, so it's just a cancel —
      // revert to Select without touching history. No drag, no marquee.
      s.setActiveTool('select');
      return;
    }
    if (s.activeTool === 'bucket') {
      // Paint bucket: fill the closed region under the press (the tool stays active so
      // several regions can be filled in a row). No drag, no marquee.
      const p = clientToLocal(e.clientX, e.clientY);
      if (p) s.paintBucketAt(p.x, p.y);
      return;
    }
    if (s.activeTool === 'text') {
      // One-shot click-to-place: create a text object at the press point and revert to Select
      // (addTextObject itself reverts the tool) — no drag-to-size.
      const p = clientToLocal(e.clientX, e.clientY);
      if (p) {
        useEditor.getState().addTextObject(p.x, p.y);
        const placed = useEditor.getState().selectedObjectId;
        if (placed) useEditor.getState().beginTextEdit(placed); // type at once, as in Flash
      }
      return;
    }
    if (
      s.activeTool === 'rect' || s.activeTool === 'ellipse' ||
      s.activeTool === 'polygon' || s.activeTool === 'star' || s.activeTool === 'line'
    ) {
      const start = clientToLocal(e.clientX, e.clientY);
      if (start) drawTool.begin(start);
      return;
    }
    if (s.activeTool === 'pen' || s.activeTool === 'motion') {
      const local = clientToLocal(e.clientX, e.clientY);
      if (!local) return;
      const d = pathTools.draft;
      // Clicking the first anchor (with >= 2 nodes drawn) closes the path.
      if (d && d.nodes.length >= 2 && nearFirstAnchor({ nodes: d.nodes, closed: false }, local, CLOSE_TOL / s.zoom)) {
        pathTools.finishPen(true);
      } else {
        pathTools.onPenPointerDown(local, true);
      }
      return;
    }
    if (s.activeTool === 'camera') {
      beginCameraDrag(e);
      return;
    }
    if (s.activeTool === 'rotate3d') {
      // A press on empty canvas with the 3D Rotation tool just clears the selection.
      if (e.button === 0) s.selectObject(null);
      return;
    }
    if (s.activeTool === 'lasso') {
      if (e.button !== 0) return;
      const p = clientToLocal(e.clientX, e.clientY);
      if (p) lassoTool.press(p, e.shiftKey);
      return;
    }
    if (s.activeTool === 'eraser') {
      const start = clientToLocal(e.clientX, e.clientY);
      if (start) eraserTool.begin(start);
      return;
    }
    if (s.activeTool === 'brush') {
      const start = clientToLocal(e.clientX, e.clientY);
      // Symmetry brush (roadmap 20): Alt+click moves the centre the copies turn about.
      if (start && e.altKey && s.brushSymmetry.mode !== 'off') {
        s.setBrushSymmetry({ cx: Math.round(start.x), cy: Math.round(start.y) });
        return;
      }
      if (start) brushTool.begin(start, e.pressure);
      return;
    }
    if (s.activeTool === 'pencil') {
      if (e.button !== 0) return;
      const start = clientToLocal(e.clientX, e.clientY);
      if (start) pencilTool.begin(start);
      return;
    }
    if (s.activeTool === 'spray') {
      if (e.button !== 0) return;
      const start = clientToLocal(e.clientX, e.clientY);
      if (start) sprayTool.begin(start);
      return;
    }
    if (s.activeTool === 'node') {
      const local = clientToObjectLocal(e.clientX, e.clientY);
      if (!local) return;
      const tol = CLOSE_TOL / s.zoom;
      if (pathTools.onNodePointerDown(local, tol)) {
        // Snap targets: every other object's stage AABB + the artboard (same set move/scale-snap
        // uses), excluding the path being edited. Consumed by the node-drag handler.
        const proj = selectEditProject(s);
        const selfId = selectedPath?.obj.id;
        const targets: AABB[] = [];
        for (const o of proj.objects) {
          if (o.isGroup || o.id === selfId) continue;
          const a = entityAABB(o, proj.objects, proj.assets, s.time);
          if (a) targets.push(a);
        }
        targets.push(...stageFrameTargets(proj));
        // Vertex targets: every path's node anchors in world coords — OTHER paths (incl. grouped, via
        // the parent-chain compose) AND the self path's other nodes (excluding the dragged one, so a
        // node snaps onto its own path's vertices). onNodePointerDown just selected the grabbed node.
        const grabbedRing = useEditor.getState().selectedNodeRing;
        const grabbedIdx = grabbedRing ? -1 : (useEditor.getState().selectedNodeIndex ?? -1);
        nodeDrag.beginGrab(targets, nodeSnapVertices(proj.objects, proj.assets, selfId ?? '', grabbedIdx, s.time));
        return;
      }
      // Missed a node/handle: clicking a segment inserts a node there — scan every ring so
      // a click on a hole's edge inserts on that compound ring.
      const rings = selectedPath?.rings ?? [];
      for (let r = 0; r < rings.length; r++) {
        const seg = hitTestSegment(rings[r], local, tol);
        if (seg) {
          useEditor.getState().insertNode(r, seg.segmentIndex, seg.t);
          break;
        }
      }
      return;
    }
    if (s.activeTool === 'scissors') {
      // Mirrors the node branch's structure: object-local conversion via the shared overlay
      // CTM, tolerance, resolve the selected object's PRIMARY ring only (ring 0 — cutting
      // never addresses compound-ring holes, and cutSelectedPathAt gates those out anyway).
      // Tool stays active (no revert) whether or not the click lands on a segment.
      const local = clientToObjectLocal(e.clientX, e.clientY);
      if (!local) return;
      const path = selectedPath?.path;
      if (!path) return;
      const tol = CLOSE_TOL / s.zoom;
      const seg = hitTestSegment(path, local, tol);
      if (!seg) return;
      // hitTestSegment's `t` is CHORD-t (linear along the anchor-to-anchor line); cutPath
      // wants CURVE-t. Straight segments' chord-t IS curve-t (segmentCubic returns null for
      // those); curved segments need the click re-projected onto the actual cubic.
      const cubic = segmentCubic(path, seg.segmentIndex);
      const curveT = cubic ? projectToCubic(cubic, local).t : seg.t;
      useEditor.getState().cutSelectedPathAt(seg.segmentIndex, curveT);
      return;
    }
    if (s.activeTool === 'select') {
      beginMarquee(e, clientToLocal);
    }
  };

  const onSvgDoubleClick = () => {
    if (previewMode) return;
    if (useEditor.getState().penDrafting) pathTools.finishPen(false);
    lassoTool.doubleClick();
  };

  // Double-click an instance's leaf to ENTER its symbol scene (edit-in-place, slice 47 edit-mode).
  const onObjectDoubleClick = (id: string) => {
    if (previewMode) return;
    const proj = selectEditProject(useEditor.getState());
    const obj = proj.objects.find((o) => o.id === id);
    if (obj && isSymbolInstance(obj, proj.assets)) useEditor.getState().enterSymbol(obj.assetId);
    // Rich text (roadmap 17): double-click a text to type in it on the Stage.
    else if (obj && proj.assets.find((a) => a.id === obj.assetId)?.kind === 'text') useEditor.getState().beginTextEdit(obj.id);
  };

  const onObjectPointerDown = (id: string, e: ReactPointerEvent) => {
    if (previewMode) return;
    if (useEditor.getState().shapeBuilder) {
      // Shape Builder mode: region overlay paths handle their own presses; an object press
      // underneath the overlay (or on a non-contributor object) is inert — no select, no drag.
      return;
    }
    if (useEditor.getState().activeTool === 'eyedropper') {
      // One-shot: press on an object restyles the selection from it (or copies to the
      // clipboard with no selection — applyStyleFrom's own semantics); any press exits
      // back to Select. No drag, no marquee. Even a locked object is a valid style source.
      e.stopPropagation();
      useEditor.getState().applyStyleFrom(id);
      useEditor.getState().setActiveTool('select');
      return;
    }
    if (useEditor.getState().activeTool === 'eraser') {
      // The eraser sweeps whatever is under the drag; a press on a shape starts a sweep too.
      e.stopPropagation();
      const start = clientToLocal(e.clientX, e.clientY);
      if (start) eraserTool.begin(start);
      return;
    }
    if (useEditor.getState().activeTool === 'rotate3d') {
      // The 3D Rotation tool turns the drawing under the press (never moves it).
      e.stopPropagation();
      if (e.button === 0) beginRotate3D(id, e);
      return;
    }
    if (useEditor.getState().activeTool === 'camera') {
      // The camera tool moves the camera, never the drawing under the press.
      e.stopPropagation();
      beginCameraDrag(e);
      return;
    }
    if (useEditor.getState().activeTool === 'lasso') {
      // A lasso starts (or adds a polygon corner) on a drawing exactly as on the background.
      e.stopPropagation();
      if (e.button !== 0) return;
      const p = clientToLocal(e.clientX, e.clientY);
      if (p) lassoTool.press(p, e.shiftKey);
      return;
    }
    if (useEditor.getState().activeTool === 'pencil') {
      // The pencil draws over existing drawings: a press on one starts a stroke, as on the background.
      e.stopPropagation();
      if (e.button !== 0) return;
      const start = clientToLocal(e.clientX, e.clientY);
      if (start) pencilTool.begin(start);
      return;
    }
    if (useEditor.getState().activeTool === 'width') {
      // Width tool: a press on a drawing selects it; its stroke then takes the Width overlay.
      e.stopPropagation();
      useEditor.getState().selectObjectOrGroup(id);
      return;
    }
    if (useEditor.getState().activeTool === 'inkBottle') {
      // Ink Bottle: stroke the drawing that was pressed (the leaf, not its group).
      e.stopPropagation();
      useEditor.getState().inkBottleAt(id);
      return;
    }
    if (useEditor.getState().activeTool === 'bucket') {
      // Paint bucket on an object: the bucket works on the ink under the point, not on the
      // pressed object as such, so it shares the background path (fill region / recolour).
      e.stopPropagation();
      const p = clientToLocal(e.clientX, e.clientY);
      if (p) useEditor.getState().paintBucketAt(p.x, p.y);
      return;
    }
    if (useEditor.getState().activeTool === 'scissors') {
      // Group-atomic routing (Fix 1a): resolve the press the SAME way the select tool does
      // (selectObjectOrGroup, below) — a grouped path's element resolves to its GROUP, never
      // the child directly (a selection the select tool never produces either). This closes
      // the mis-parenting hole where cutting a grouped child would leave piece b outside the
      // group; `cutSelectedPathAt`'s own parentId gate (store-level) closes the same hole for
      // any direct/stale caller that bypasses this Stage press entirely.
      //
      // Press-press consistency (Fix 3): only ATTEMPT the cut when the pressed object is the
      // one that was ALREADY selected before this press. Previously this branch always
      // re-selected first and then hit-tested against whatever overlay CTM happened to be
      // mounted — which usually meant "stale/absent CTM on a newly-selected object" (so the
      // cut silently no-op'd on the first press) but is NOT guaranteed: if the pressed object
      // shares the same local coordinate space as the object that was PREVIOUSLY selected
      // (its overlay group is still mounted, live, synchronously inside this handler), the
      // stale CTM reads as perfectly valid and the cut would land on the wrong object through
      // the wrong transform. Checking identity against the pre-press selection makes the flow
      // uniformly press-to-select, press-again-to-cut, regardless of any CTM coincidence.
      e.stopPropagation();
      const s = useEditor.getState();
      const preSelectedId = s.selectedObjectId;
      if (sourceObjectId(id) !== preSelectedId) {
        s.selectObjectOrGroup(id);
        return;
      }
      // No lock check here (unlike, say, a delete/duplicate press handler would need): this is a
      // MUTATING op, but `cutSelectedPathAt` itself gates on `isLockedInTree` (store-level, so
      // every entry point — this one and the background-press branch below — inherits the guard
      // for free, and any future direct caller can't bypass it by skipping a Stage-side check).
      const local = clientToObjectLocal(e.clientX, e.clientY);
      const path = local ? selectEditablePath(useEditor.getState()) : null;
      if (local && path) {
        const tol = CLOSE_TOL / s.zoom;
        const seg = hitTestSegment(path, local, tol);
        if (seg) {
          const cubic = segmentCubic(path, seg.segmentIndex);
          const curveT = cubic ? projectToCubic(cubic, local).t : seg.t;
          useEditor.getState().cutSelectedPathAt(seg.segmentIndex, curveT);
        }
      }
      return;
    }
    const downProj = selectEditProject(useEditor.getState());
    const target = downProj.objects.find((o) => o.id === id);
    // inert: a locked object — or one inside a locked group (cascade) — bubbles to background -> deselect
    if (target && isLockedInTree(target, new Map(downProj.objects.map((o) => [o.id, o])))) return;
    e.stopPropagation();
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      useEditor.getState().toggleObjectOrGroup(id); // selection-building gesture: no move-drag (slice 42: whole group)
      return;
    }
    // Dragging a member of an existing multi-selection moves the whole set (slice 37).
    // Otherwise collapse to the clicked object's GROUP (slice 42) — which may itself be
    // several objects, so we must re-read the selection AFTER expansion to decide whether
    // this is a single- or multi-object drag (a one-gesture click-drag on a grouped
    // object must move the whole group, not just the clicked member).
    const ids = useEditor.getState().selectedObjectIds;
    const alreadyMulti = ids.includes(id) && ids.length > 1;
    if (!alreadyMulti) useEditor.getState().selectObjectOrGroup(id);
    // A grouped object resolves to its GROUP container (slice 45b): the drag moves the whole
    // group as a unit — preview its children, commit via nudgeSelected (selectedObjectIds is
    // now [groupId]) which keyframes the group when auto-key is on (animatable, 45d) else its
    // base. Groups always begin a move-drag (regardless of auto-key). Snap the children-bbox
    // like a multi-move (slice 44).
    const grp =
      !alreadyMulti
        ? selectEditProject(useEditor.getState()).objects.find(
            (o) => o.id === useEditor.getState().selectedObjectId && o.isGroup,
          )
        : undefined;
    if (grp) {
      const proj = selectEditProject(useEditor.getState());
      const t = useEditor.getState().time;
      const children = proj.objects.filter((o) => o.parentId === grp.id);
      const items = children.map((o) => {
        const sm = sampleObject(o, t);
        return { id: o.id, ox: sm.x, oy: sm.y };
      });
      const childIds = new Set(children.map((o) => o.id));
      const memberBoxes: AABB[] = [];
      const targets: AABB[] = [];
      for (const o of proj.objects) {
        if (o.isGroup) continue;
        const box = objectAABB(o, proj.assets.find((a) => a.id === o.assetId), t);
        if (!box) continue;
        if (childIds.has(o.id)) memberBoxes.push(box);
        else targets.push(box);
      }
      targets.push(...stageFrameTargets(proj));
      objectDrag.begin({
        id: grp.id, startX: e.clientX, startY: e.clientY, scale: clientScale() ?? undefined, originX: 0, originY: 0, curX: 0, curY: 0, moved: false,
        baseAABB: groupBBox(memberBoxes), targets, multi: { items, dx: 0, dy: 0 },
      });
      return;
    }
    // Only begin a move-drag when auto-key is on (editing is otherwise blocked).
    if (!useEditor.getState().autoKey) return;
    const dragIds = alreadyMulti ? ids : useEditor.getState().selectedObjectIds;
    if (dragIds.length > 1) {
      const proj = selectEditProject(useEditor.getState());
      const t = useEditor.getState().time;
      // The MOVING objects: each selected entity, expanding a group container to its children
      // (a group has no node — it previews via its children; the commit moves the group's
      // base because nudgeSelected reads selectedObjectIds, which still holds the group id).
      const movingLockById = new Map(proj.objects.map((o) => [o.id, o]));
      const dragSet = new Set(dragIds);
      const moving = dragIds.flatMap((sid) => {
        const o = proj.objects.find((ob) => ob.id === sid);
        if (!o || isLockedInTree(o, movingLockById)) return []; // skip locked (incl. via parent group)
        if (o.followId && followsAnyOf(proj.objects, o, dragSet)) return []; // moves with its selected parent
        return o.isGroup ? proj.objects.filter((c) => c.parentId === o.id) : [o];
      });
      const items = moving.map((o) => {
        const s = sampleObject(o, t);
        return { id: o.id, ox: s.x, oy: s.y };
      });
      // Snap (slice 44): the group bbox of the MOVING objects, plus snap targets = every
      // other object's stage AABB + the artboard (mirrors single-drag).
      const sel = new Set(moving.map((o) => o.id));
      const memberBoxes: AABB[] = [];
      const targets: AABB[] = [];
      for (const o of proj.objects) {
        if (o.isGroup) continue; // group containers have no box of their own
        const box = objectAABB(o, proj.assets.find((as) => as.id === o.assetId), t);
        if (!box) continue;
        if (sel.has(o.id)) {
          memberBoxes.push(box);
        } else {
          targets.push(box);
        }
      }
      targets.push(...stageFrameTargets(proj));
      objectDrag.begin({
        id, startX: e.clientX, startY: e.clientY, scale: clientScale() ?? undefined, originX: 0, originY: 0, curX: 0, curY: 0, moved: false,
        baseAABB: groupBBox(memberBoxes), targets, multi: { items, dx: 0, dy: 0 },
      });
      return;
    }
    const obj = selectEditProject(useEditor.getState()).objects.find((o) => o.id === id);
    if (!obj) return;
    const origin = sampleObject(obj, useEditor.getState().time);
    // Snapping targets: every other object's stage AABB + the artboard (slice 33).
    const proj = selectEditProject(useEditor.getState());
    const dragTime = useEditor.getState().time;
    const targets: AABB[] = [];
    for (const o of proj.objects) {
      if (o.id === id || o.isGroup) continue; // group containers have no box; their children count individually
      const a = entityAABB(o, proj.objects, proj.assets, dragTime); // objectAABB for leaves, instanceAABB for instances (47b)
      if (a) targets.push(a);
    }
    targets.push(...stageFrameTargets(proj));
    // Layer parenting (roadmap 20): a follower moves in its parent's space, and it or anything
    // following it repaints through the frame so the whole chain tracks the drag.
    const follows = followsInChain(proj.objects, obj);
    const followed = follows || followerTreeIds(proj.objects, obj.id).size > 0;
    objectDrag.begin({
      id, startX: e.clientX, startY: e.clientY, scale: clientScale() ?? undefined,
      originX: origin.x, originY: origin.y, curX: origin.x, curY: origin.y, moved: false,
      // entityAABB so a symbol instance (objectAABB is null for it) snaps by its scene bbox (47b).
      baseAABB: entityAABB(obj, proj.objects, proj.assets, dragTime), targets,
      ...(follows ? { parentLinks: ancestorLinks(proj.objects, obj, dragTime, proj.assets) } : {}),
      ...(followed ? { previewAsContainer: true } : {}),
    });
  };

  // Begin a group-scale drag from a handle on the multi-selection bbox (slice 40). Captures
  // each object's origin transform + resolved anchor; commits via setObjectsTransforms on up.
  // Live-preview a group container's handle drag: a group has no DOM node, so compose the
  // in-progress group transform (`prefix`) onto each child's node — exactly the 45a
  // computeFrame composition. On release the commit writes the group base and applyFrame
  // re-renders identically (slice 45b).
  // Defined after previewSubtree below; rewritten to recompute-frame so a group's instance and
  // nested-group children (which have no DOM node of their own) preview too — see below.

  // Live-preview a CONTAINER that has no DOM node of its own (a symbol instance or a group):
  // recompute the frame from a project where the container carries the in-progress transform as
  // a static base (tracks stripped so it samples to `base`), then apply ONLY this container's own
  // leaves (`ownRenderId`). Reusing computeFrame — the exact commit path — makes the preview match
  // the committed result by construction; touching only this container's leaves means a mixed
  // multi-selection drag never reverts sibling objects' in-progress previews (slice 47b, review).
  const previewSubtree = (
    proj: Project,
    containerId: string,
    base: Transform2D,
    time: number,
    ownRenderId: (id: string) => boolean,
  ) => {
    const container = proj.objects.find((o) => o.id === containerId);
    if (!container) return;
    const previewObj = { ...container, base, tracks: {} };
    const previewProj = { ...proj, objects: proj.objects.map((o) => (o.id === containerId ? previewObj : o)) };
    const own = computeFrame(previewProj, time).filter((it) => ownRenderId(it.objectId));
    applyFrameToNodes(nodes, own);
  };

  // An instance renders only as `instId/…` leaves.
  const previewInstanceChildren = (proj: Project, instance: SceneObject, time: number, base: Transform2D) => {
    previewSubtree(proj, instance.id, base, time, (id) => id.startsWith(`${instance.id}/`));
  };

  // A group's subtree leaves — leaf children, instance leaves (`instId/…`), and nested-group
  // leaves — are all resolved by computeFrame's parent-chain walk. Filter to the group's own
  // subtree: split a composite renderId at the first '/' to map it back to its proj.objects-level
  // producer, then keep it iff that producer is a descendant of the group (so a mixed multi-select
  // drag never reverts a sibling's preview).
  //
  // This closure is ALSO reused (review fix) for a single REPEATED LEAF dragged directly — not
  // nested in an actual group. Its `@k` copies render as `<id>`/`<id>@k` (no descendants, since
  // the leaf isn't a real container), so also match the container's own id: `sourceObjectId(id)
  // === group.id` is true for the leaf's own render + every copy, but never true for a real
  // group's descendants (a group container itself never appears as a renderId — `flattenInstances`
  // skips `isGroup` objects), so the two cases can't collide.
  const previewGroupChildren = (proj: Project, group: SceneObject, time: number, base: Transform2D) => {
    const descendants = groupDescendantIds(proj.objects, group.id);
    // Layer parenting (roadmap 20): whatever follows the container moves with it too.
    for (const f of followerTreeIds(proj.objects, group.id)) descendants.add(f);
    previewSubtree(proj, group.id, base, time, (id) => sourceObjectId(id) === group.id || descendants.has(sourceObjectId(id)));
  };

  // True when exactly one GROUP container is selected (its bbox handles edit the group's
  // transform — keyframed when auto-key is on, base when off; slices 45b/45d).
  const isSingleGroupSelected = () => {
    const ids = useEditor.getState().selectedObjectIds;
    return ids.length === 1 && !!selectEditProject(useEditor.getState()).objects.find((o) => o.id === ids[0] && o.isGroup);
  };

  const onGroupHandlePointerDown = (hid: HandleId, e: ReactPointerEvent) => {
    if (previewMode) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId); // robust drag delivery (like the other handles)
    if (!groupBounds) return;
    // A single GROUP transforms regardless of auto-key (the commit keyframes it when auto-key
    // is on, else writes base — 45d).
    if (!isSingleGroupSelected() && !useEditor.getState().autoKey) return;
    const w = groupBounds.maxX - groupBounds.minX;
    const h = groupBounds.maxY - groupBounds.minY;
    const pos = handleLocalPositions(w, h);
    const opp = oppositeHandle(hid as ScaleHandleId);
    const corner = { x: groupBounds.minX + pos[hid].x, y: groupBounds.minY + pos[hid].y };
    const pivot = { x: groupBounds.minX + pos[opp].x, y: groupBounds.minY + pos[opp].y };
    const sxAxis = hid === 'e' || hid === 'w' || hid.length === 2; // corners + left/right edges
    const syAxis = hid === 'n' || hid === 's' || hid.length === 2; // corners + top/bottom edges
    const proj = selectEditProject(useEditor.getState());
    const t = useEditor.getState().time;
    const scaleLockById = new Map(proj.objects.map((o) => [o.id, o]));
    const items = selectedIds
      .map((id) => proj.objects.find((o) => o.id === id))
      .filter((o): o is SceneObject => !!o && !isLockedInTree(o, scaleLockById) && !o.hidden)
      .map((o) => {
        const oAsset = proj.assets.find((a) => a.id === o.assetId);
        const st = sampleObject(o, t, oAsset?.kind === 'vector' ? oAsset.primitive : undefined);
        const r = resolveObjectAnchor(o, oAsset, st);
        return { id: o.id, ox: st.x, oy: st.y, osx: st.scaleX, osy: st.scaleY, ax: r ? r.anchorX : o.anchorX, ay: r ? r.anchorY : o.anchorY };
      });
    // Snap targets: every other top-level object's stage AABB + the artboard (same set move-snap uses).
    const scaleTargets: AABB[] = [];
    for (const o of proj.objects) {
      if (o.isGroup || selectedIds.includes(o.id)) continue; // skip the things being scaled
      const a = entityAABB(o, proj.objects, proj.assets, t);
      if (a) scaleTargets.push(a);
    }
    scaleTargets.push(...stageFrameTargets(proj));
    scaleDrag.beginGroup({ pivot, corner, sxAxis, syAxis, items, targets: scaleTargets, sx: 1, sy: 1, moved: false });
  };

  // Begin a group-rotate drag from the handle above the multi-selection bbox (slice 41).
  const onGroupRotatePointerDown = (e: ReactPointerEvent) => {
    if (previewMode) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (!groupBounds) return;
    if (!isSingleGroupSelected() && !useEditor.getState().autoKey) return;
    const start = clientToLocal(e.clientX, e.clientY);
    if (!start) return;
    const center = { x: (groupBounds.minX + groupBounds.maxX) / 2, y: (groupBounds.minY + groupBounds.maxY) / 2 };
    const proj = selectEditProject(useEditor.getState());
    const t = useEditor.getState().time;
    const rotLockById = new Map(proj.objects.map((o) => [o.id, o]));
    const items = selectedIds
      .map((id) => proj.objects.find((o) => o.id === id))
      .filter((o): o is SceneObject => !!o && !isLockedInTree(o, rotLockById) && !o.hidden)
      .map((o) => {
        const oAsset = proj.assets.find((a) => a.id === o.assetId);
        const st = sampleObject(o, t, oAsset?.kind === 'vector' ? oAsset.primitive : undefined);
        const r = resolveObjectAnchor(o, oAsset, st);
        return { id: o.id, ox: st.x, oy: st.y, orot: st.rotation, ax: r ? r.anchorX : o.anchorX, ay: r ? r.anchorY : o.anchorY };
      });
    rotateDrag.beginGroup({ center, start, items, theta: 0, moved: false });
  };

  useEffect(() => {
    // Shared deps for the extracted transform-drag hooks, captured here (same point the inline
    // branches captured them) so the delegated move/end behave identically to the old code.
    const rotateCtx = { nodes, clientToLocal, setRotateHud, rotateHandleGroupRef, previewGroupChildren, previewInstanceChildren };
    const scaleCtx = { nodes, zoom, clientToLocal, setSnapGuides, contentRef, handleGroupRef, scaleGroupRef, previewGroupChildren, previewInstanceChildren };
    const objectCtx = { nodes, setSnapGuides, setSpacingGuides, setDragOffset, previewGroupChildren, previewInstanceChildren };
    const nodeCtx = { clientToLocal, clientToObjectLocal, stageToObjectLocal, setSnapGuides, zoom, pathToolsRef };
    const onMove = (e: PointerEvent) => {
      // Each interaction is delegated to its hook, which self-gates on its own ref/tool and
      // returns true when it consumed the event (the interactions are mutually exclusive, so the
      // order is immaterial). Snap-bypass (hold Cmd/Ctrl) is read per-hook from the event.
      if (scaleDrag.move(e, scaleCtx)) return;
      if (rotateDrag.move(e, rotateCtx)) return;
      if (skewDrag.move(e, rotateCtx)) return;
      if (rotate3dDrag.move(e, { ...rotateCtx, overlayRef: rotate3dOverlayRef })) return;
      if (gradientMove(e)) return;
      const tool = useEditor.getState().activeTool;
      if (tool === 'pen' || tool === 'motion') {
        const local = clientToLocal(e.clientX, e.clientY);
        if (local) {
          pathToolsRef.current.onPenDrag(local);
          pathToolsRef.current.onPenPointerMove(local);
        }
        return;
      }
      if (nodeDrag.move(e, nodeCtx)) return;
      if (brushTool.move(e, clientToLocal)) return;
      if (pencilTool.move(e, clientToLocal)) return;
      if (sprayTool.move(e, clientToLocal)) return;
      if (eraserTool.move(e, clientToLocal)) return;
      if (lassoTool.move(e, clientToLocal)) return;
      if (cameraTool.move(e, clientToLocal)) return;
      if (drawTool.move(e, clientToLocal)) return;
      if (panZoom.panMove(e)) return;
      if (marqueeMove(e, clientToLocal)) return;
      if (objectDrag.move(e, objectCtx)) return;
    };
    const onUp = () => {
      if (scaleDrag.end(scaleCtx)) return;
      if (rotateDrag.end(rotateCtx)) return;
      if (skewDrag.end(rotateCtx)) return;
      if (rotate3dDrag.end(rotateCtx)) return;
      if (endMarquee()) return;
      if (gradientEnd()) return;
      const tool = useEditor.getState().activeTool;
      if (tool === 'pen' || tool === 'motion') {
        pathToolsRef.current.onPenPointerUp();
        return;
      }
      if (nodeDrag.end(nodeCtx)) return;
      if (brushTool.end()) return;
      if (pencilTool.end()) return;
      if (sprayTool.end()) return;
      if (eraserTool.end()) return;
      if (lassoTool.end()) return;
      if (cameraTool.end()) return;
      if (drawTool.end()) return;
      if (objectDrag.end(objectCtx)) return;
      panZoom.endPan(); // pan-up (and any no-match) falls through here
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Through the camera, the scene draws inside the same [data-savig-camera] group the exports use.
  // The group is always there (bare when not looking through the camera) so toggling the view
  // never remounts the leaves the imperative painter has already positioned.
  const wrapCamera = (leaves: React.ReactNode) => (
    <g
      data-savig-camera={cameraView ? '' : undefined}
      data-testid={cameraView ? 'camera-view' : undefined}
      transform={cameraView ? cameraTransform(cameraPose, project.meta.width, project.meta.height) : undefined}
    >
      {leaves}
    </g>
  );

  return (
    <div className={`${styles.root} ${rulersVisible ? styles.withRulers : ''}`}>
      <svg
        ref={svgRef}
        tabIndex={-1}
        className={styles.svg}
        viewBox={`0 0 ${project.meta.width} ${project.meta.height}`}
        onPointerDownCapture={(e) => {
          if (!previewMode) viewTools.onPointerDownCapture(e);
        }}
        onPointerDown={onBackgroundPointerDown}
        onDoubleClick={() => {
          if (activeTool === 'rotateView') useEditor.getState().setViewRotation(0);
          else onSvgDoubleClick();
        }}
        onWheel={(e) => {
          // The camera tool's wheel zooms the camera, not the editor view.
          if (cameraView && activeTool === 'camera' && !previewMode) cameraTool.wheel(e.deltaY, cameraPose);
          else panZoom.onWheel(e);
        }}
        onPointerMove={(e) => setStageCursor(clientToLocal(e.clientX, e.clientY))}
        onPointerLeave={() => setStageCursor(null)}
        onDragOver={(e) => {
          if (previewMode) return;
          const types = e.dataTransfer.types;
          if (types.includes('application/x-savig-symbol') || types.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          if (previewMode) return;
          // Bitmap import (spec 2026-11-15-bitmap-import): image files dropped from the desktop
          // join the library and land centred on the drop point.
          const files = Array.from(e.dataTransfer.files ?? []);
          // A dropped .savig (or Animate .fla) opens as a document in its own tab.
          const project = files.find((f) => /\.(savig|fla)$/i.test(f.name));
          if (project) {
            e.preventDefault();
            void openDroppedProject(project);
            return;
          }
          // A dropped Lottie (.json / .lottie) or Photoshop (.psd / .psb) document joins the library
          // as a symbol placed at the drop.
          const lotties = files.filter((f) => /\.(json|lottie|psd|psb)$/i.test(f.name));
          if (lotties.length > 0) {
            e.preventDefault();
            const p = clientToLocal(e.clientX, e.clientY);
            void (async () => {
              for (const f of lotties) await (/\.(psd|psb)$/i.test(f.name) ? importPsdFile : importLottieFile)(f, p ?? undefined);
            })();
            const rest = files.filter((f) => !lotties.includes(f));
            if (rest.length > 0) void dropImageFiles(rest, p);
            return;
          }
          if (files.length > 0) {
            e.preventDefault();
            const p = clientToLocal(e.clientX, e.clientY);
            void dropImageFiles(files, p);
            return;
          }
          const symId = e.dataTransfer.getData('application/x-savig-symbol');
          if (!symId) return;
          e.preventDefault();
          const p = clientToLocal(e.clientX, e.clientY);
          if (p) useEditor.getState().placeSymbolInstanceAt(symId, p.x, p.y);
        }}
      >
        <g ref={contentRef} transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})${viewRotation ? ` rotate(${viewRotation}, ${project.meta.width / 2}, ${project.meta.height / 2})` : ''}`}>
          {/* buildDefs' sanitized svg-asset markup legitimately needs parsed-markup
              injection (gradients/tints/clip defs render as real JSX below instead —
              React cannot mix children with dangerouslySetInnerHTML on one element,
              hence two <defs> siblings; multiple <defs> are valid SVG). */}
          <defs dangerouslySetInnerHTML={{ __html: defs }} />
          <defs>
            {clipEls}
            {tintEls}
            {filterEls}
          </defs>
          {gridEnabled &&
            Math.floor(project.meta.width / gridSize) + Math.floor(project.meta.height / gridSize) <= 400 && (
              <g data-testid="grid-overlay" pointerEvents="none">
                {Array.from({ length: Math.floor(project.meta.width / gridSize) + 1 }, (_, i) => i * gridSize).map((x) => (
                  <line key={`gx${x}`} x1={x} y1={0} x2={x} y2={project.meta.height} stroke="var(--color-accent)" strokeWidth={0.5 / zoom} opacity={0.18} />
                ))}
                {Array.from({ length: Math.floor(project.meta.height / gridSize) + 1 }, (_, i) => i * gridSize).map((y) => (
                  <line key={`gy${y}`} x1={0} y1={y} x2={project.meta.width} y2={y} stroke="var(--color-accent)" strokeWidth={0.5 / zoom} opacity={0.18} />
                ))}
              </g>
            )}
          <rect
            ref={previewRef}
            data-testid="draw-preview"
            visibility="hidden"
            fill="none"
            stroke="var(--color-accent)"
            strokeDasharray="4 2"
            pointerEvents="none"
          />
          <path
            ref={primitivePreviewRef}
            data-testid="primitive-preview"
            visibility="hidden"
            fill="none"
            stroke="var(--color-accent)"
            strokeDasharray="4 2"
            pointerEvents="none"
          />
          <path
            ref={eraserPreviewRef}
            data-testid="eraser-preview"
            visibility="hidden"
            fill="none"
            stroke="var(--color-accent)"
            strokeOpacity={0.35}
            strokeLinecap="round"
            strokeLinejoin="round"
            pointerEvents="none"
          />
          {symmetryGuides && (
            <g data-testid="symmetry-guides" pointerEvents="none">
              {symmetryGuides.lines.map(([x1, y1, x2, y2], i) => (
                <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--color-accent)" strokeOpacity={0.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
              ))}
              <circle cx={symmetryGuides.cx} cy={symmetryGuides.cy} r={4} fill="none" stroke="var(--color-accent)" vectorEffect="non-scaling-stroke" />
            </g>
          )}
          <path
            ref={brushPreviewRef}
            data-testid="brush-preview"
            visibility="hidden"
            fill="none"
            stroke="var(--color-accent)"
            pointerEvents="none"
          />
          <g
            ref={sprayPreviewRef}
            data-testid="spray-preview"
            visibility="hidden"
            fill="var(--color-accent)"
            fillOpacity={0.5}
            pointerEvents="none"
          />
          {frameGhosts && (
            <g data-testid="frame-onion-skins" pointerEvents="none">
              {frameGhosts.map((g) => {
                const tint = g.side === 'before' ? 'var(--onion-before)' : 'var(--onion-after)';
                return (
                  <g key={`${g.side}-${g.keyId}`} data-testid={`frame-onion-${g.side}-${g.rank}`} opacity={ONION_OPACITY[g.rank] ?? 0.2}>
                    {g.shapes.map((sh) => {
                      const Tag = sh.tag;
                      return (
                        <g key={sh.id} transform={sh.transform}>
                          <Tag {...sh.attrs} fill={tint} fillOpacity={0.18} stroke={tint} strokeWidth={1.5 / zoom} />
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </g>
          )}
          {onionGhosts &&
            (() => {
              const { obj, asset } = onionGhosts;
              const ghost = (ghostTime: number, tint: string, opacity: number, key: string) => {
                // asset is narrowed to kind==='vector' above (onionGhosts gate) — thread its
                // primitive spec so an animated sides/starPoints/innerRatio/primitiveRotation
                // track regenerates the ghost path too (parity with the live render/other overlays).
                const gs = sampleObject(obj, ghostTime, asset.primitive);
                if (asset.shapeType === 'path') {
                  const path = gs.path ?? asset.path ?? { nodes: [], closed: false };
                  const anchor = resolveAnchor(obj, gs, 'path', pathBounds(path));
                  return (
                    <g key={key} transform={buildTransform(gs, anchor.anchorX, anchor.anchorY)} opacity={opacity}>
                      <path
                        data-testid={key}
                        d={pathToD(path)}
                        fill={tint}
                        fillOpacity={0.18}
                        stroke={tint}
                        strokeWidth={1.5 / zoom}
                      />
                    </g>
                  );
                }
                const anchor = resolveAnchor(obj, gs, asset.shapeType);
                const ShapeTag = asset.shapeType === 'rect' ? 'rect' : 'ellipse';
                return (
                  <g key={key} transform={buildTransform(gs, anchor.anchorX, anchor.anchorY)} opacity={opacity}>
                    <ShapeTag
                      data-testid={key}
                      {...geometryToSvgAttrs(asset.shapeType, gs.geometry ?? {})}
                      fill={tint}
                      fillOpacity={0.18}
                      stroke={tint}
                      strokeWidth={1.5 / zoom}
                    />
                  </g>
                );
              };
              return (
                <g data-testid="onion-skins" pointerEvents="none">
                  {onionGhosts.before.map((t, i) =>
                    ghost(t, 'var(--onion-before)', ONION_OPACITY[i] ?? 0.2, `onion-ghost-before-${i}`),
                  )}
                  {onionGhosts.after.map((t, i) =>
                    ghost(t, 'var(--onion-after)', ONION_OPACITY[i] ?? 0.2, `onion-ghost-after-${i}`),
                  )}
                </g>
              );
            })()}
          {wrapCamera((() => {
            // Render leaves, grouping consecutive clipping leaves under a
            // <g clipPath="url(#id)"> wrapper (slice 47e). Non-clipping leaves
            // render individually as before (parity when clip absent).
            const renderOneleaf = (leaf: (typeof renderLeaves)[number]) => {
              const o = leaf.object;
              const renderId = leaf.renderId;
              const topId = sourceObjectId(renderId); // instances are atomic in 47a: route to the top-level ancestor; repeater copies route to their source
              const asset = assetsById.get(o.assetId);
              if (asset?.kind === 'vector') {
                // Render shapes as real React elements so all attribute values (incl.
                // style.fill/stroke and the path `d`, which may derive from a loaded
                // .savig) are escaped by React — no dangerouslySetInnerHTML.
                // Effective gradients = the playhead sample (animated track) or the
                // static asset gradient. Matches the export's resolution exactly so the
                // editor preview shows the gradient even when it lives only on a track.
                const sampledObj = sampleObject(o, time, asset.primitive);
                // During a gradient-handle drag, preview the in-progress gradient on
                // the dragged object's paint so the fill/stroke updates live.
                const dragG = gradientDrag && selectedGradient?.obj.id === o.id ? gradientDrag : null;
                // A bitmap fill (roadmap 18) is a <pattern> under the fill gradient's id, as in the export.
                const bitmap = resolveBitmapFill(asset, assetsById);
                const fillGrad = bitmap
                  ? undefined
                  : dragG?.property === 'fill'
                    ? dragG.gradient
                    : (sampledObj.fillGradient ?? asset.style.fillGradient);
                const strokeGrad =
                  dragG?.property === 'stroke'
                    ? dragG.gradient
                    : (sampledObj.strokeGradient ?? asset.style.strokeGradient);
                // Dash: pathLength-normalized; offset = sampled (animated) ?? static.
                // Spread into both shape branches; undefined props are omitted by React.
                // Stroke scale mode (roadmap 19): the width computeFrame paints, so React's own
                // attribute matches it (and returns to the plain width when the mode is cleared).
                const strokeWidth = asset.style.strokeScale && !o.boolean && !hasWidthProfile(asset.style)
                  ? (() => {
                      const box = asset.shapeType === 'path' ? pathBounds(sampledObj.path ?? asset.path ?? { nodes: [], closed: false }) : undefined;
                      const anchor = resolveAnchor(o, sampledObj, asset.shapeType, box);
                      const t = (leaf.transformPrefix ? leaf.transformPrefix + ' ' : '') + buildTransform(sampledObj, anchor.anchorX, anchor.anchorY);
                      const w = scaledStrokeWidth(asset.style, t);
                      return w === undefined ? asset.style.strokeWidth : Number(fmt(w));
                    })()
                  : asset.style.strokeWidth;
                const dashed = !!asset.style.strokeDasharray && asset.style.strokeDasharray.length > 0;
                const trim = !dashed && sampledObj.trim ? trimToDashAttrs(sampledObj.trim) : null;
                const dashProps = dashed
                  ? {
                      strokeDasharray: asset.style.strokeDasharray!.join(' '),
                      pathLength: 1,
                      strokeDashoffset: sampledObj.strokeDashoffset ?? asset.style.strokeDashoffset ?? 0,
                    }
                  : trim
                    ? {
                        pathLength: 1,
                        strokeDasharray: trim['stroke-dasharray'],
                        strokeDashoffset: trim['stroke-dashoffset'],
                      }
                    : {};
                if (asset.shapeType === 'path') {
                  // Live boolean: the rendered path is the clip of its operands at the playhead
                  // (applyFrame re-drives `d` each frame; this sets the initial `d` + the evenodd
                  // fill-rule, which applyFrame does not touch).
                  const boolRings = o.boolean ? resolveBooleanRings(project, o, time) : null;
                  // Variable-width stroke (spec 2026-11-18-variable-width): the stroke draws as a
                  // filled outline after the shape (applyFrame re-drives its `d` when the path moves).
                  // Art / pattern brush (roadmap 20): the drawing bent along the path, in its own
                  // colours (applyFrame re-drives each piece's `d` when the path moves).
                  const brushSrc = !o.boolean && hasStrokeBrush(asset.style) ? brushSource(project.assets, asset.style.strokeBrush.assetId) : null;
                  const brushDs = brushSrc && asset.style.strokeBrush
                    ? (() => {
                        const own = brushStrokeDs(sampledObj.path ?? asset.path ?? { nodes: [], closed: false }, asset.style.strokeBrush, brushSrc);
                        if (sampledObj.path) return own;
                        for (const ring of asset.compoundRings ?? []) {
                          brushStrokeDs(ring, asset.style.strokeBrush, brushSrc).forEach((d, i) => {
                            if (d) own[i] = own[i] ? `${own[i]} ${d}` : d;
                          });
                        }
                        return own;
                      })()
                    : null;
                  const brushScale = asset.style.strokeBrush?.scale && asset.style.strokeBrush.scale > 0 ? asset.style.strokeBrush.scale : 1;
                  const widthD =
                    !brushDs && !o.boolean && hasWidthProfile(asset.style)
                      ? sampledObj.path
                        ? widthStrokeD(sampledObj.path, asset.style)
                        : widthStrokeD(asset.path, asset.style, asset.compoundRings)
                      : null;
                  const strokePaint = strokeGrad ? paintRef(`savig-grad-${renderId}-stroke`) : asset.style.stroke;
                  return (
                    <g
                      key={renderId}
                      ref={register(renderId)}
                      data-testid={`object-${renderId}`}
                      data-savig-object={renderId}
                      data-selected={topId === selectedId}
                      className={styles.object}
                      onPointerDown={(e) => onObjectPointerDown(topId, e)}
                      onDoubleClick={() => onObjectDoubleClick(topId)}
                    >
                      <path
                        d={
                          boolRings
                            ? (boolRings.length > 0 ? pathToDRings(boolRings[0], boolRings.slice(1)) : '')
                            : sampledObj.path
                              ? pathToD(sampledObj.path)
                              : asset.path
                                ? pathToDRings(asset.path, asset.compoundRings)
                                : ''
                        }
                        fillRule={
                          boolRings ? 'evenodd' : asset.compoundRings && asset.compoundRings.length > 0 ? 'evenodd' : undefined
                        }
                        fill={fillGrad || bitmap ? paintRef(`savig-grad-${renderId}-fill`) : asset.style.fill}
                        {...(widthD !== null || brushDs
                          ? { stroke: 'none' }
                          : {
                              stroke: strokePaint,
                              strokeWidth,
                              strokeLinecap: asset.style.strokeLinecap,
                              strokeLinejoin: asset.style.strokeLinejoin,
                              ...dashProps,
                            })}
                      />
                      {widthD !== null && <path data-savig-width="" d={widthD} fill={strokePaint} />}
                      {brushDs && brushSrc && (
                        <g data-savig-brush="">
                          {brushSrc.pieces.map((piece, i) => (
                            <path
                              key={i}
                              d={brushDs[i]}
                              fill={piece.fill}
                              {...(piece.stroke !== 'none'
                                ? { stroke: piece.stroke, strokeWidth: piece.strokeWidth * brushScale, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }
                                : { stroke: 'none' })}
                            />
                          ))}
                        </g>
                      )}
                      {fillGrad && <GradientEl id={`savig-grad-${renderId}-fill`} g={fillGrad} />}
                      {bitmap && <BitmapPatternEl id={`savig-grad-${renderId}-fill`} fill={bitmap.fill} image={bitmap.image} />}
                      {strokeGrad && <GradientEl id={`savig-grad-${renderId}-stroke`} g={strokeGrad} />}
                    </g>
                  );
                }
                const geometry = sampledObj.geometry ?? {};
                // Geometry flows through the shared geometryToSvgAttrs so it matches
                // export/runtime.
                const geomAttrs = geometryToSvgAttrs(asset.shapeType, geometry);
                const ShapeTag = asset.shapeType === 'rect' ? 'rect' : 'ellipse';
                return (
                  <g
                    key={renderId}
                    ref={register(renderId)}
                    data-testid={`object-${renderId}`}
                    data-savig-object={renderId}
                    data-selected={topId === selectedId}
                    className={styles.object}
                    onPointerDown={(e) => onObjectPointerDown(topId, e)}
                      onDoubleClick={() => onObjectDoubleClick(topId)}
                  >
                    <ShapeTag
                      {...geomAttrs}
                      fill={fillGrad || bitmap ? paintRef(`savig-grad-${renderId}-fill`) : asset.style.fill}
                      stroke={strokeGrad ? paintRef(`savig-grad-${renderId}-stroke`) : asset.style.stroke}
                      strokeWidth={strokeWidth}
                      strokeLinecap={asset.style.strokeLinecap}
                      strokeLinejoin={asset.style.strokeLinejoin}
                      {...dashProps}
                    />
                    {fillGrad && <GradientEl id={`savig-grad-${renderId}-fill`} g={fillGrad} />}
                      {bitmap && <BitmapPatternEl id={`savig-grad-${renderId}-fill`} fill={bitmap.fill} image={bitmap.image} />}
                    {strokeGrad && <GradientEl id={`savig-grad-${renderId}-stroke`} g={strokeGrad} />}
                  </g>
                );
              }
              if (asset?.kind === 'text') {
                // Positioned at local (0,0); the <g> transform (applied imperatively by applyFrame)
                // places it. text-before-edge baseline matches the export. (M5 slice 9)
                // Text-on-path (Task 2): a bound + resolvable textPath swaps the plain <text> for
                // one wrapped in <textPath>, driven by the SAME helper the export/runtime use, at
                // the current playhead time. The <path> def is a sibling inside this leaf's own
                // <g> (GradientEl precedent above — `id` resolves anywhere in the SVG document
                // regardless of DOM nesting). The <g>'s own transform is left unset either way
                // (imperative-only, applyFrame precedent); when bound, applyFrame itself emits an
                // identity transform (frame.ts), so no JSX-level branching is needed here.
                const resolvedTextPath = o.textPath ? resolveTextPath(project, o, time) : null;
                const textPathId = `savig-textpath-${renderId}`;
                if (!resolvedTextPath && isRichText(asset)) {
                  // Rich text (roadmap 17): the shared engine markup (lines, styles, animator
                  // pieces), exactly what the export writes.
                  return (
                    <g
                      key={renderId}
                      ref={register(renderId)}
                      data-testid={`object-${renderId}`}
                      data-savig-object={renderId}
                      data-selected={topId === selectedId}
                      className={styles.object}
                      onPointerDown={(e) => onObjectPointerDown(topId, e)}
                      onDoubleClick={() => onObjectDoubleClick(topId)}
                      dangerouslySetInnerHTML={{ __html: richTextElement(asset, o.textAnimator, time, measureTextRun) }}
                    />
                  );
                }
                return (
                  <g
                    key={renderId}
                    ref={register(renderId)}
                    data-testid={`object-${renderId}`}
                    data-savig-object={renderId}
                    data-selected={topId === selectedId}
                    className={styles.object}
                    onPointerDown={(e) => onObjectPointerDown(topId, e)}
                    onDoubleClick={() => onObjectDoubleClick(topId)}
                  >
                    {resolvedTextPath && (
                      <path id={textPathId} d={resolvedTextPath.worldD} pathLength={1} fill="none" />
                    )}
                    <text
                      x={0}
                      y={0}
                      fontSize={asset.fontSize}
                      fontFamily={asset.fontFamily}
                      fill={asset.fill}
                      stroke={asset.stroke && asset.stroke !== 'none' ? asset.stroke : undefined}
                      strokeWidth={asset.stroke && asset.stroke !== 'none' ? asset.strokeWidth : undefined}
                      textAnchor={asset.textAnchor}
                      dominantBaseline="text-before-edge"
                    >
                      {resolvedTextPath ? (
                        <textPath href={`#${textPathId}`} startOffset={fmt(resolvedTextPath.startOffset)}>
                          {textBody(o, asset.content, time)}
                        </textPath>
                      ) : (
                        textBody(o, asset.content, time)
                      )}
                    </text>
                  </g>
                );
              }
              return (
                <use
                  key={renderId}
                  ref={register(renderId)}
                  data-testid={`object-${renderId}`}
                  data-savig-object={renderId}
                  data-selected={topId === selectedId}
                  className={styles.object}
                  href={`#savig-asset-${o.assetId}`}
                  onPointerDown={(e) => onObjectPointerDown(topId, e)}
                      onDoubleClick={() => onObjectDoubleClick(topId)}
                />
              );
            };

            // Group consecutive clipping leaves under a <g clipPath> wrapper, and tinted
            // leaves under a <g filter> wrapper (slice 47f). Both may apply simultaneously
            // (outer tint, inner clip). INVARIANT: all leaves of one symbol instance are
            // contiguous because flattenInstances processes each symbol's subtree depth-first.
            // Mask layers (spec 2026-11-13): mask-CONTENT leaves render inside alpha <mask> defs
            // (still registered, so the imperative painter animates them); drawn leaves are wrapped
            // in <g mask> runs via a small open-wrapper stack, outermost mask first — the same
            // structure renderSceneBody emits, so preview == export. No masks => no change.
            const maskContent = renderLeaves.filter((l) => l.maskOf);
            const drawnLeaves = maskContent.length > 0 ? renderLeaves.filter((l) => !l.maskOf) : renderLeaves;
            const root: React.ReactNode[] = [];
            if (maskContent.length > 0) {
              const byMask = new Map<string, (typeof renderLeaves)[number][]>();
              for (const l of maskContent) byMask.set(l.maskOf!, [...(byMask.get(l.maskOf!) ?? []), l]);
              root.push(
                <defs key="mask-defs" data-testid="mask-defs">
                  {[...byMask].flatMap(([id, ls]) =>
                    // Mask modes (spec 2026-11-14-mask-modes): same def structure as the export.
                    maskDefParts(id, ls[0].maskStyle).map((d) => (
                      <mask key={d.id} id={d.id} data-testid={`mask-def-${d.id}`} maskUnits="userSpaceOnUse" {...MASK_REGION} {...{ 'mask-type': d.type }}>
                        {d.content ? (
                          ls.map(renderOneleaf)
                        ) : (
                          <>
                            <rect {...MASK_REGION} fill="#fff" />
                            <rect {...MASK_REGION} fill="#000" mask={`url(#${d.srcId})`} />
                          </>
                        )}
                      </mask>
                    )),
                  )}
                </defs>,
              );
            }
            // Filters and blend modes share the stack: each leaf's wrap chain interleaves <g mask>,
            // <g filter> and <g style=mix-blend-mode>.
            const openMasks: { ref: WrapRef; children: React.ReactNode[] }[] = [];
            let maskRun = 0;
            const sink = () => (openMasks.length > 0 ? openMasks[openMasks.length - 1].children : root);
            const enterMasks = (want: WrapRef[]) => {
              let common = 0;
              while (
                common < openMasks.length && common < want.length &&
                openMasks[common].ref.kind === want[common].kind && openMasks[common].ref.id === want[common].id
              ) common++;
              while (openMasks.length > common) {
                const done = openMasks.pop()!;
                sink().push(
                  done.ref.kind === 'blend' ? (
                    <g key={`blend-run-${maskRun++}`} style={{ mixBlendMode: done.ref.mode }} data-testid={`blend-group-${done.ref.id}`}>
                      {done.children}
                    </g>
                  ) : done.ref.kind === 'filter' ? (
                    <g key={`filter-run-${maskRun++}`} filter={`url(#${done.ref.id})`} data-testid={`filter-group-${done.ref.id}`}>
                      {done.children}
                    </g>
                  ) : (
                    <g key={`mask-run-${maskRun++}`} mask={`url(#${done.ref.id})`} data-testid={`mask-group-${done.ref.id}`}>
                      {done.children}
                    </g>
                  ),
                );
              }
              for (let k = common; k < want.length; k++) openMasks.push({ ref: want[k], children: [] });
            };
            const output = { push: (n: React.ReactNode) => sink().push(n) };
            let idx = 0;
            while (idx < drawnLeaves.length) {
              const leaf = drawnLeaves[idx];
              enterMasks(leafWrapChain(leaf));
              const runClipId = leaf.clipId;
              const runTintId = leaf.tintId;
              if (runClipId || runTintId) {
                const run: (typeof renderLeaves)[number][] = [];
                while (
                  idx < drawnLeaves.length &&
                  drawnLeaves[idx].clipId === runClipId &&
                  drawnLeaves[idx].tintId === runTintId &&
                  sameWrapChain(leafWrapChain(drawnLeaves[idx]), leafWrapChain(leaf))
                ) {
                  run.push(drawnLeaves[idx]);
                  idx++;
                }
                // Build innermost → outermost: clip wraps leaves, tint wraps clip.
                let node: React.ReactNode = run.map(renderOneleaf);
                if (runClipId) {
                  node = (
                    <g key={`clip-group-${runClipId}`} clipPath={`url(#${runClipId})`} data-testid={`clip-group-${runClipId}`}>
                      {node}
                    </g>
                  );
                }
                if (runTintId) {
                  node = (
                    <g key={`tint-group-${runTintId}`} filter={`url(#${runTintId})`} data-testid={`tint-group-${runTintId}`}>
                      {node}
                    </g>
                  );
                }
                output.push(node);
              } else {
                output.push(renderOneleaf(leaf));
                idx++;
              }
            }
            enterMasks([]); // close any still-open mask/filter wrappers
            return root;
          })())}
          {/* Stage frame + out-of-bounds scrim. Rendered ABOVE the object leaves so
              out-of-bounds content is dimmed, but BELOW the selection handles/overlays
              (which come after) so handles stay crisp. Purely visual — pointerEvents=none
              keeps out-of-bounds objects clickable. */}
          {frameEnabled &&
            (() => {
              const W = project.meta.width;
              const H = project.meta.height;
              const M = 100000; // far-outside extent; the scrim covers any pan/zoom viewport
              return (
                <g data-testid="stage-frame-overlay" pointerEvents="none">
                  <path
                    data-testid="stage-scrim"
                    d={`M${-M} ${-M} H${W + M} V${H + M} H${-M} Z M0 0 H${W} V${H} H0 Z`}
                    fillRule="evenodd"
                    fill="var(--stage-scrim)"
                  />
                  <rect
                    data-testid="stage-frame"
                    x={0}
                    y={0}
                    width={W}
                    height={H}
                    fill="none"
                    stroke="var(--stage-frame)"
                    strokeWidth={1.5 / zoom}
                  />
                </g>
              );
            })()}
          {editedGrid && !previewMode && (() => {
            const g = editedGrid;
            const pad = 20 / zoom;
            return (
              <g data-testid="scale9-guides" pointerEvents="none" stroke="var(--color-accent)" strokeWidth={1 / zoom} strokeDasharray={`${4 / zoom} ${3 / zoom}`}>
                {[g.x + g.left, g.x + g.width - g.right].map((x, i) => (
                  <line key={`x${i}`} data-testid={`scale9-guide-x${i}`} x1={x} x2={x} y1={g.y - pad} y2={g.y + g.height + pad} />
                ))}
                {[g.y + g.top, g.y + g.height - g.bottom].map((y, i) => (
                  <line key={`y${i}`} data-testid={`scale9-guide-y${i}`} y1={y} y2={y} x1={g.x - pad} x2={g.x + g.width + pad} />
                ))}
              </g>
            );
          })()}
          {cameraScope && !cameraView && !previewMode && project.camera && (
            <polygon
              data-testid="camera-frame"
              points={cameraFrameCorners(cameraPose, project.meta.width, project.meta.height).map((q) => `${fmt(q.x)},${fmt(q.y)}`).join(' ')}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth={1.5 / zoom}
              strokeDasharray={`${6 / zoom} ${4 / zoom}`}
              pointerEvents="none"
            />
          )}
          {/* Live-boolean operand ghosts (slice 3c): faint, clickable outlines of the active
              boolean's operands. fill="transparent" + pointerEvents:'all' makes the whole area
              select; stopPropagation prevents the canvas-background deselect. */}
          {/* Outline-only hit target (pointerEvents 'stroke' on a wide transparent stroke): the
              mask's INTERIOR is exactly where its masked objects show, so it must stay clickable
              through to them. */}
          {!previewMode && maskGhosts.map((g) => (
            <g key={`mask-ghost-${g.id}`} data-testid={`mask-ghost-${g.id}`}>
              <path
                d={g.d}
                fillRule="evenodd"
                fill="none"
                stroke="var(--color-accent)"
                strokeOpacity={g.id === selectedId ? 0.9 : 0.55}
                strokeWidth={1.25 / zoom}
                strokeDasharray={`${6 / zoom} ${3 / zoom}`}
                pointerEvents="none"
              />
              <path
                data-testid={`mask-ghost-hit-${g.id}`}
                d={g.d}
                fill="none"
                stroke="transparent"
                strokeWidth={8 / zoom}
                style={{ pointerEvents: 'stroke', cursor: 'move' }}
                onPointerDown={(e) => onObjectPointerDown(g.id, e)}
              />
            </g>
          ))}
          {operandGhosts.map((g) => (
            <path
              key={`operand-ghost-${g.id}`}
              data-testid={`operand-ghost-${g.id}`}
              data-operand-of={g.boolId}
              d={g.d}
              fillRule="evenodd"
              fill="transparent"
              stroke="var(--color-accent)"
              strokeOpacity={0.5}
              strokeWidth={1 / zoom}
              strokeDasharray={`${4 / zoom} ${3 / zoom}`}
              style={{ pointerEvents: 'all', cursor: 'pointer' }}
              onPointerDown={(e) => {
                if (previewMode) return;
                e.stopPropagation();
                // Mirror onObjectPointerDown's eyedropper branch: a one-shot style-pick, not a
                // selection change — a ghost press under the eyedropper must restyle from the
                // operand and revert to Select, exactly like pressing the operand's own object
                // would (the ghost is just a differently-drawn hit target for the same object).
                if (useEditor.getState().activeTool === 'eyedropper') {
                  useEditor.getState().applyStyleFrom(g.id);
                  useEditor.getState().setActiveTool('select');
                  return;
                }
                useEditor.getState().selectObject(g.id);
              }}
            />
          ))}
          {/* Shape Builder overlay (art-tools #7 Task 3): one clickable path per atomic
              planar-arrangement region of the frozen operands. Non-alt click on a region with
              2+ contributors unions them (size-1 is inert — nothing to merge); Alt-click on ANY
              region (including size-1) punches that region out of its contributors.
              stopPropagation keeps the background/object press handlers' Shape-Builder
              early-exits meaningful (they only see presses that MISS every region path). */}
          {shapeBuilderRegions.map((region, i) => (
            <path
              key={`sb-region-${i}`}
              data-testid={`sb-region-${i}`}
              data-hovered={hoveredRegionIndex === i ? 'true' : undefined}
              data-contributors={region.contributorObjectIds.join(',')}
              d={region.d}
              fillRule="evenodd"
              fill="var(--color-accent)"
              fillOpacity={hoveredRegionIndex === i ? 0.35 : 0.12}
              stroke={hoveredRegionIndex === i ? 'var(--color-accent)' : 'none'}
              strokeWidth={hoveredRegionIndex === i ? 1.5 / zoom : 0}
              style={{ pointerEvents: 'all', cursor: 'pointer' }}
              onPointerEnter={() => setHoveredRegionIndex(i)}
              onPointerLeave={() => setHoveredRegionIndex((cur) => (cur === i ? null : cur))}
              onPointerDown={(e) => {
                if (previewMode) return;
                e.stopPropagation();
                const s = useEditor.getState();
                if (e.altKey) {
                  s.shapeBuilderPunch(region.rings, region.contributorObjectIds);
                } else if (region.contributorObjectIds.length >= 2) {
                  s.shapeBuilderMerge(region.contributorObjectIds);
                }
              }}
            />
          ))}
          {!selectedWarp && selectedVector && (
            <g ref={handleGroupRef} transform={selectedVector.transform} data-testid="resize-handles">
              {HANDLE_IDS.map((id) => {
                const pos = handleLocalPositions(selectedVector.width, selectedVector.height)[id];
                const size = HANDLE_SIZE / zoom;
                return (
                  <rect
                    key={id}
                    data-testid={`handle-${id}`}
                    x={pos.x - size / 2}
                    y={pos.y - size / 2}
                    width={size}
                    height={size}
                    fill="var(--color-accent)"
                    stroke="var(--color-panel)"
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => onHandlePointerDown(id, e)}
                  />
                );
              })}
            </g>
          )}
          {!selectedWarp && selectedScalable && (
            <g ref={scaleGroupRef} transform={selectedScalable.transform} data-testid="scale-handles">
              {SCALE_HANDLE_IDS.map((id) => {
                const pos = scaleHandleLocalPositions(selectedScalable.bbox)[id];
                const size = HANDLE_SIZE / zoom;
                return (
                  <rect
                    key={id}
                    data-testid={`scale-handle-${id}`}
                    x={pos.x - size / 2}
                    y={pos.y - size / 2}
                    width={size}
                    height={size}
                    fill="var(--color-accent)"
                    stroke="var(--color-panel)"
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => onScaleHandlePointerDown(id, e)}
                  />
                );
              })}
            </g>
          )}
          {selectedScalable && assetsById.get(selectedScalable.obj.assetId)?.kind === 'text' && !selectedScalable.obj.textPath && (
            textEdit && textEdit.objectId === selectedScalable.obj.id ? (
              <TextEditOverlay
                objectId={selectedScalable.obj.id}
                asset={assetsById.get(selectedScalable.obj.assetId) as TextAsset}
                bbox={selectedScalable.bbox}
                transform={selectedScalable.transform}
              />
            ) : (
              <TextWidthHandle
                asset={assetsById.get(selectedScalable.obj.assetId) as TextAsset}
                bbox={selectedScalable.bbox}
                transform={selectedScalable.transform}
                zoom={zoom}
              />
            )
          )}
          {selectedGradient && (
            <g
              ref={gradientHandleGroupRef}
              transform={selectedGradient.transform}
              data-testid="gradient-handles"
            >
              {(() => {
                const liveGradient = gradientDrag?.gradient ?? selectedGradient.gradient;
                const handles = gradientHandlePositions(liveGradient, selectedGradient.bbox);
                const size = HANDLE_SIZE / zoom;
                const byId = Object.fromEntries(handles.map((h) => [h.id, h] as const));
                const lines =
                  liveGradient.type === 'linear'
                    ? ([['start', 'end']] as const)
                    : ([['center', 'radius'], ['center', 'focal']] as const);
                return (
                  <>
                    {lines.map(([a, b]) =>
                      byId[a] && byId[b] ? (
                        <line
                          key={`${a}-${b}`}
                          x1={byId[a].x}
                          y1={byId[a].y}
                          x2={byId[b].x}
                          y2={byId[b].y}
                          stroke="var(--color-accent)"
                          strokeWidth={1 / zoom}
                          pointerEvents="none"
                        />
                      ) : null,
                    )}
                    {handles.map((h) => (
                      <circle
                        key={h.id}
                        data-testid={`gradient-handle-${h.id}`}
                        cx={h.x}
                        cy={h.y}
                        r={size / 2}
                        fill="var(--color-panel)"
                        stroke="var(--color-accent)"
                        strokeWidth={1 / zoom}
                        style={{ cursor: 'pointer' }}
                        onPointerDown={(e) => onGradientHandlePointerDown(h.id, e)}
                      />
                    ))}
                  </>
                );
              })()}
            </g>
          )}
          {activeTool === 'rotate3d' && selectedRotatable && (
            <g ref={rotate3dOverlayRef} transform={selectedRotatable.transform} data-testid="rotate3d-overlay" pointerEvents="none">
              {/* The object's own axes through its anchor: X (tip) red, Y (turn) green. */}
              <rect
                x={selectedRotatable.bbox.x}
                y={selectedRotatable.bbox.y}
                width={selectedRotatable.bbox.width}
                height={selectedRotatable.bbox.height}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={1}
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
              <line
                data-testid="rotate3d-axis-x"
                x1={selectedRotatable.bbox.x - 12 / zoom}
                x2={selectedRotatable.bbox.x + selectedRotatable.bbox.width + 12 / zoom}
                y1={selectedRotatable.anchorY}
                y2={selectedRotatable.anchorY}
                stroke="#ef4444"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
              <line
                data-testid="rotate3d-axis-y"
                x1={selectedRotatable.anchorX}
                x2={selectedRotatable.anchorX}
                y1={selectedRotatable.bbox.y - 12 / zoom}
                y2={selectedRotatable.bbox.y + selectedRotatable.bbox.height + 12 / zoom}
                stroke="#22c55e"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          )}
          {!selectedWarp && selectedRotatable && activeTool === 'select' && (
            <g
              ref={rotateHandleGroupRef}
              transform={selectedRotatable.transform}
              data-testid="rotate-handle-overlay"
            >
              {(() => {
                const { base, handle } = rotateHandleLocal(selectedRotatable.bbox, ROTATE_STALK / zoom);
                const size = HANDLE_SIZE / zoom;
                return (
                  <>
                    <line
                      x1={base.x}
                      y1={base.y}
                      x2={handle.x}
                      y2={handle.y}
                      stroke="var(--color-accent)"
                      strokeWidth={1 / zoom}
                      pointerEvents="none"
                    />
                    {SKEW_HANDLE_IDS.map((id) => {
                      const pos = skewHandleLocalPositions(selectedRotatable.bbox, SKEW_OFFSET / zoom)[id];
                      const long = (size * 1.4) / 2;
                      const thin = size / 4;
                      const horizontal = id === 'n' || id === 's';
                      return (
                        <rect
                          key={id}
                          data-testid={`skew-handle-${id}`}
                          aria-label={horizontal ? 'Skew horizontally' : 'Skew vertically'}
                          x={pos.x - (horizontal ? long : thin)}
                          y={pos.y - (horizontal ? thin : long)}
                          width={2 * (horizontal ? long : thin)}
                          height={2 * (horizontal ? thin : long)}
                          fill="var(--color-panel)"
                          stroke="var(--color-accent)"
                          strokeWidth={1 / zoom}
                          style={{ cursor: horizontal ? 'ew-resize' : 'ns-resize' }}
                          onPointerDown={(e) => onSkewHandlePointerDown(id, e)}
                        />
                      );
                    })}
                    <circle
                      data-testid="rotate-handle"
                      cx={handle.x}
                      cy={handle.y}
                      r={size / 2}
                      fill="var(--color-panel)"
                      stroke="var(--color-accent)"
                      strokeWidth={1 / zoom}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={onRotateHandlePointerDown}
                    />
                  </>
                );
              })()}
            </g>
          )}
          {selectedWeights && weightPaint && (
            <WeightPaintOverlay
              obj={selectedWeights.obj}
              objects={project.objects}
              path={selectedWeights.path}
              transform={selectedWeights.transform}
              time={time}
              zoom={zoom}
              boneIndex={selectedWeights.boneIndex}
              radius={weightPaint.radius}
              strength={weightPaint.strength}
              mode={weightPaint.mode}
              onCommit={(w) => useEditor.getState().setSkinWeights(selectedWeights.obj.id, w)}
            />
          )}
          {selectedWarp && selectedWarp.mode === 'pins' && (
            <PinWarpOverlay
              obj={selectedWarp.obj}
              path={selectedWarp.src.path}
              box={selectedWarp.src.box}
              transform={selectedWarp.transform}
              time={time}
              zoom={zoom}
              handleSize={HANDLE_SIZE / zoom}
              onAdd={(p) => useEditor.getState().addWarpPinAt(p)}
              onMove={(id, p) => useEditor.getState().moveWarpPinTo(id, p)}
              onRemove={(id) => useEditor.getState().removeWarpPin(id)}
            />
          )}
          {selectedWarp && selectedWarp.mode !== 'pins' && (
            <WarpOverlay
              mode={selectedWarp.mode}
              transform={selectedWarp.transform}
              box={selectedWarp.src.box}
              path={selectedWarp.src.path}
              rings={selectedWarp.src.rings}
              zoom={zoom}
              handleSize={HANDLE_SIZE / zoom}
              onCommit={(warp) => useEditor.getState().warpSelected(warp)}
            />
          )}
          {selectedWidth && (
            <WidthOverlay
              transform={selectedWidth.transform}
              path={selectedWidth.path}
              style={selectedWidth.style}
              zoom={zoom}
              handleSize={HANDLE_SIZE / zoom}
              onCommit={(profile) => useEditor.getState().setWidthProfile(profile)}
            />
          )}
          <path
            ref={lassoPreviewRef}
            data-testid="lasso-preview"
            visibility="hidden"
            fill="var(--color-accent)"
            fillOpacity={0.08}
            stroke="var(--color-accent)"
            strokeWidth={1 / zoom}
            strokeDasharray={`${4 / zoom} ${3 / zoom}`}
            pointerEvents="none"
          />
          {pathTools.draft && pathTools.draft.nodes.length > 0 && (
            <g data-testid="pen-draft" pointerEvents="none">
              <path
                d={pathToD({ nodes: pathTools.draft.nodes, closed: false })}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={1 / zoom}
              />
              {pathTools.draft.cursor && (
                <line
                  x1={pathTools.draft.nodes[pathTools.draft.nodes.length - 1].anchor.x}
                  y1={pathTools.draft.nodes[pathTools.draft.nodes.length - 1].anchor.y}
                  x2={pathTools.draft.cursor.x}
                  y2={pathTools.draft.cursor.y}
                  stroke="var(--color-accent)"
                  strokeWidth={1 / zoom}
                  strokeDasharray="4 2"
                />
              )}
              {pathTools.draft.nodes.map((n, i) => (
                <circle
                  key={i}
                  cx={n.anchor.x}
                  cy={n.anchor.y}
                  r={(i === 0 ? 5 : 3) / zoom}
                  fill={i === 0 ? 'var(--color-panel)' : 'var(--color-accent)'}
                  stroke="var(--color-accent)"
                  strokeWidth={1 / zoom}
                />
              ))}
            </g>
          )}
          {(() => {
            const sel = project.objects.find((o) => o.id === selectedId);
            if (!sel?.motionPath || sel.hidden || isLockedInTree(sel, lockById)) return null;
            // The guide lives in stage coordinates (same space as object base.x/y),
            // so it renders directly in this content group with NO per-object transform.
            // Editor-only chrome — never part of the exported document.
            const followed = sampleObject(sel, time);
            return (
              <g data-testid="motion-guide" pointerEvents="none">
                <path
                  d={pathToD(sel.motionPath.path)}
                  fill="none"
                  stroke="var(--color-progress)"
                  strokeWidth={1.5 / zoom}
                  strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                />
                <circle
                  data-testid="motion-marker"
                  cx={followed.x}
                  cy={followed.y}
                  r={4 / zoom}
                  fill="var(--color-progress)"
                />
              </g>
            );
          })()}
          {selectedPath && (
            <g ref={overlayGroupRef} transform={selectedPath.transform} data-testid="node-overlay">
              {selectedPath.rings.map((ring, r) =>
                ring.nodes.map((n, i) => (
                  <g key={`${r}-${i}`}>
                    {n.in && (
                      <>
                        <line
                          x1={n.anchor.x}
                          y1={n.anchor.y}
                          x2={n.anchor.x + n.in.x}
                          y2={n.anchor.y + n.in.y}
                          stroke="var(--color-accent)"
                          strokeWidth={1 / zoom}
                        />
                        <circle cx={n.anchor.x + n.in.x} cy={n.anchor.y + n.in.y} r={3 / zoom} fill="var(--color-accent)" />
                      </>
                    )}
                    {n.out && (
                      <>
                        <line
                          x1={n.anchor.x}
                          y1={n.anchor.y}
                          x2={n.anchor.x + n.out.x}
                          y2={n.anchor.y + n.out.y}
                          stroke="var(--color-accent)"
                          strokeWidth={1 / zoom}
                        />
                        <circle cx={n.anchor.x + n.out.x} cy={n.anchor.y + n.out.y} r={3 / zoom} fill="var(--color-accent)" />
                      </>
                    )}
                    <rect
                      data-testid={r === 0 ? `node-${i}` : `node-${r}-${i}`}
                      x={n.anchor.x - (4 / zoom)}
                      y={n.anchor.y - (4 / zoom)}
                      width={8 / zoom}
                      height={8 / zoom}
                      fill={r === selectedNodeRing && i === selectedNodeIndex ? 'var(--color-accent)' : 'var(--color-panel)'}
                      stroke="var(--color-accent)"
                      strokeWidth={1 / zoom}
                    />
                    {/* per-node easing markers are a primary-path morph construct (ring 0 only) */}
                    {r === 0 && editedNodeEasings?.[i] != null && (
                      <circle
                        data-testid={`node-easing-marker-${i}`}
                        cx={n.anchor.x}
                        cy={n.anchor.y}
                        r={7 / zoom}
                        fill="none"
                        stroke="var(--color-accent)"
                        strokeWidth={1 / zoom}
                        pointerEvents="none"
                      />
                    )}
                  </g>
                )),
              )}
            </g>
          )}
          {corrOverlay && (
            <g transform={corrOverlay.transform} data-testid="correspondence-overlay">
              {/* ghost B nodes (drop targets) */}
              {corrOverlay.to.nodes.map((n, j) => (
                <circle
                  key={`b-${j}`}
                  data-testid={`corr-b-${j}`}
                  cx={n.anchor.x}
                  cy={n.anchor.y}
                  r={4 / zoom}
                  fill="none"
                  stroke="var(--color-text-dim)"
                  strokeWidth={1 / zoom}
                  pointerEvents="all"
                  onPointerUp={(e) => {
                    if (previewMode) return;
                    e.stopPropagation(); // don't let the link drop also pan/select the stage
                    const ai = corrDragRef.current;
                    corrDragRef.current = null;
                    if (ai !== null) useEditor.getState().setCorrespondenceLink(ai, j);
                  }}
                />
              ))}
              {/* grow-from-point markers (dashed) for unreferenced B nodes */}
              {corrOverlay.grow.map((j) => (
                <circle
                  key={`grow-${j}`}
                  data-testid={`grow-target-${j}`}
                  cx={corrOverlay!.to.nodes[j].anchor.x}
                  cy={corrOverlay!.to.nodes[j].anchor.y}
                  r={6 / zoom}
                  fill="none"
                  stroke="var(--color-text-dim)"
                  strokeWidth={1 / zoom}
                  strokeDasharray={`${2 / zoom} ${2 / zoom}`}
                  pointerEvents="none"
                />
              ))}
              {/* links */}
              {corrOverlay.links.map((s) => (
                <line
                  key={`link-${s.ai}`}
                  data-testid={`corr-link-${s.ai}`}
                  x1={s.ax}
                  y1={s.ay}
                  x2={s.bx}
                  y2={s.by}
                  stroke={corrOverlay!.crossing ? 'var(--color-danger)' : 'var(--color-accent)'}
                  strokeWidth={1.5 / zoom}
                  pointerEvents="none"
                />
              ))}
              {/* draggable A handles (start a link drag) */}
              {corrOverlay.from.nodes.map((n, i) => (
                <rect
                  key={`a-${i}`}
                  data-testid={`corr-a-${i}`}
                  x={n.anchor.x - 4 / zoom}
                  y={n.anchor.y - 4 / zoom}
                  width={8 / zoom}
                  height={8 / zoom}
                  fill="var(--color-accent)"
                  style={{ cursor: 'grab' }}
                  onPointerDown={(e) => {
                    if (previewMode) return;
                    e.stopPropagation(); // start a link drag without triggering stage drag/select
                    corrDragRef.current = i;
                  }}
                />
              ))}
            </g>
          )}
          {/* Multi-select outlines (slice 36): a thin dashed box per selected object.
              Handles (single-object) draw above; this just makes the set visible. */}
          {selectedIds.map((sid) => {
            const o = project.objects.find((x) => x.id === sid);
            const a = o && !o.hidden ? entityAABB(o, project.objects, project.assets, time) : null;
            // Only objects that actually move follow the drag offset; a locked member
            // (excluded from the multi-drag — incl. via a locked parent group) keeps its outline put (slice 37 review).
            const off = dragOffset && o && !isLockedInTree(o, lockById) ? dragOffset : null;
            return a ? (
              <rect
                key={`sel-${sid}`}
                data-testid={`selection-outline-${sid}`}
                x={a.minX + (off?.dx ?? 0)}
                y={a.minY + (off?.dy ?? 0)}
                width={a.maxX - a.minX}
                height={a.maxY - a.minY}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={1 / zoom}
                strokeDasharray={`${3 / zoom} ${3 / zoom}`}
                pointerEvents="none"
              />
            ) : null;
          })}
          {/* Group scale handles for a multi-selection (slice 40). */}
          {groupBounds && (
            <g data-testid="group-handles">
              <rect
                x={groupBounds.minX}
                y={groupBounds.minY}
                width={groupBounds.maxX - groupBounds.minX}
                height={groupBounds.maxY - groupBounds.minY}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={1 / zoom}
                pointerEvents="none"
              />
              {HANDLE_IDS.map((hid) => {
                const p = handleLocalPositions(groupBounds.maxX - groupBounds.minX, groupBounds.maxY - groupBounds.minY)[hid];
                return (
                  <rect
                    key={hid}
                    data-testid={`group-handle-${hid}`}
                    x={groupBounds.minX + p.x - 4 / zoom}
                    y={groupBounds.minY + p.y - 4 / zoom}
                    width={8 / zoom}
                    height={8 / zoom}
                    fill="var(--color-accent)"
                    onPointerDown={(e) => onGroupHandlePointerDown(hid, e)}
                  />
                );
              })}
              {/* Rotate handle: a stalk + circle above the group bbox top-centre (slice 41). */}
              <line
                x1={(groupBounds.minX + groupBounds.maxX) / 2}
                y1={groupBounds.minY}
                x2={(groupBounds.minX + groupBounds.maxX) / 2}
                y2={groupBounds.minY - ROTATE_STALK / zoom}
                stroke="var(--color-accent)"
                strokeWidth={1 / zoom}
                pointerEvents="none"
              />
              <circle
                data-testid="group-rotate-handle"
                cx={(groupBounds.minX + groupBounds.maxX) / 2}
                cy={groupBounds.minY - ROTATE_STALK / zoom}
                r={5 / zoom}
                fill="var(--color-accent)"
                onPointerDown={onGroupRotatePointerDown}
              />
            </g>
          )}
          {/* Bones (spec 2026-11-13-bone-tool): wedges, tip pose handles, Bone tool capture. */}
          <BoneOverlay
            objects={project.objects}
            time={time}
            fps={project.meta.fps}
            zoom={zoom}
            clientToLocal={clientToLocal}
            disabled={previewMode}
            onPreview={(pose) => {
              const proj = pose ? { ...project, objects: posedObjects(project.objects, pose) } : project;
              applyFrameToNodes(nodes, computeFrame(proj, time));
            }}
          />
          {/* Shape hints (spec 2026-11-14-shape-hints): lettered markers on a tween's start/end key. */}
          <ShapeHintOverlay
            objects={project.objects}
            layer={targetFrameLayer}
            time={time}
            fps={project.meta.fps}
            zoom={zoom}
            clientToLocal={clientToLocal}
            disabled={previewMode}
          />
          {/* Marquee (rubber-band) selection rect (slice 38). */}
          {marquee && (
            <rect
              data-testid="marquee"
              x={marquee.minX}
              y={marquee.minY}
              width={marquee.maxX - marquee.minX}
              height={marquee.maxY - marquee.minY}
              fill="var(--color-accent)"
              fillOpacity={0.08}
              stroke="var(--color-accent)"
              strokeWidth={1 / zoom}
              strokeDasharray={`${3 / zoom} ${3 / zoom}`}
              pointerEvents="none"
            />
          )}
          {/* Alignment guides for the active move-drag snap (slice 33). */}
          {snapGuides.x !== null && (
            <line
              data-testid="snap-guide-x"
              x1={snapGuides.x}
              y1={-100000}
              x2={snapGuides.x}
              y2={100000}
              stroke="var(--color-accent)"
              strokeWidth={1 / zoom}
              pointerEvents="none"
            />
          )}
          {snapGuides.y !== null && (
            <line
              data-testid="snap-guide-y"
              x1={-100000}
              y1={snapGuides.y}
              x2={100000}
              y2={snapGuides.y}
              stroke="var(--color-accent)"
              strokeWidth={1 / zoom}
              pointerEvents="none"
            />
          )}
          {spacingGuides.map((g, i) => {
            const mx = (g.x1 + g.x2) / 2;
            const my = (g.y1 + g.y2) / 2;
            const tick = 4 / zoom; // perpendicular end caps
            return (
              <g key={`sp-${i}`} data-testid="spacing-guide" pointerEvents="none">
                <line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="var(--color-accent)" strokeWidth={1 / zoom} />
                {g.orientation === 'h' ? (
                  <>
                    <line x1={g.x1} y1={g.y1 - tick} x2={g.x1} y2={g.y1 + tick} stroke="var(--color-accent)" strokeWidth={1 / zoom} />
                    <line x1={g.x2} y1={g.y2 - tick} x2={g.x2} y2={g.y2 + tick} stroke="var(--color-accent)" strokeWidth={1 / zoom} />
                  </>
                ) : (
                  <>
                    <line x1={g.x1 - tick} y1={g.y1} x2={g.x1 + tick} y2={g.y1} stroke="var(--color-accent)" strokeWidth={1 / zoom} />
                    <line x1={g.x2 - tick} y1={g.y2} x2={g.x2 + tick} y2={g.y2} stroke="var(--color-accent)" strokeWidth={1 / zoom} />
                  </>
                )}
                <text
                  x={mx + (g.orientation === 'v' ? 6 / zoom : 0)}
                  y={my - (g.orientation === 'h' ? 4 / zoom : 0)}
                  fontSize={11 / zoom}
                  fill="var(--color-accent)"
                  stroke="var(--color-panel)"
                  strokeWidth={3 / zoom}
                  paintOrder="stroke"
                  textAnchor="middle"
                  style={{ userSelect: 'none' }}
                >
                  {Math.round(g.gap)}
                </text>
              </g>
            );
          })}
          {rotateHud && (
            <text
              data-testid="rotate-readout"
              data-snapped={rotateHud.snapped ? 'true' : 'false'}
              x={rotateHud.x + 16 / zoom}
              y={rotateHud.y - 16 / zoom}
              fontSize={12 / zoom}
              fontWeight={rotateHud.snapped ? 700 : 400}
              fill="var(--color-accent)"
              stroke="var(--color-panel)"
              strokeWidth={3 / zoom}
              paintOrder="stroke"
              style={{ userSelect: 'none' }}
              pointerEvents="none"
            >
              {rotateHud.label}
            </text>
          )}
        </g>
      </svg>
      <StageRulers />
      <StageCaption />
      {viewRotation !== 0 && !previewMode && (
        // View rotation (roadmap 19): the angle, and one click back to upright.
        <button
          type="button"
          className={styles.viewRotation}
          data-testid="view-rotation"
          title="The view is rotated (the artwork is not). Click to reset."
          aria-label={`Reset view rotation (${Math.round(viewRotation)}°)`}
          onClick={() => useEditor.getState().setViewRotation(0)}
        >
          ⟳ {Math.round(viewRotation)}°
        </button>
      )}
      {shapeBuilder && (
        <div
          data-testid="sb-hint"
          style={{
            position: 'absolute',
            right: 12,
            bottom: 12,
            padding: '4px 10px',
            borderRadius: 4,
            background: 'var(--color-panel)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
            fontSize: 12,
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          Click: merge · Alt-click: punch · Esc: done
        </div>
      )}
    </div>
  );
}

/** Captions (roadmap 19): the default track's cue at the playhead (master time), over the bottom
 *  of the Stage, like the published player shows it. */
function StageCaption() {
  const text = useEditor((s) => (s.showCaptions ? captionTextAt(defaultCaptionTrack(s.history.present.captions), selectMasterTime(s)) : ''));
  if (!text) return null;
  return (
    <div className={styles.caption} data-testid="stage-caption" aria-live="polite">
      {text}
    </div>
  );
}

