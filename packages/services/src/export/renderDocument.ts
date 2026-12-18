import {
  isBoxAsset,
  textAnimatorMarkup,
  isRichText,
  richTextElement,
  measureTextRun,
  initialTextFieldVars,
  textFieldDisplay,
  withFieldDisplay,
  buildTransform,
  cameraLayerOf,
  computeCameraTransform,
  computeSceneCameraTransform,
  escapeAttr,
  filterPrimitives,
  FILTER_ELEMENT_ATTRS,
  flattenInstances,
  hasActiveFilters,
  fmt,
  gradientToSvg,
  bitmapFillToSvg,
  resolveBitmapFill,
  warpedPath,
  groupTransformPrefix,
  followsInChain,
  isExposedAt,
  isRenderHidden,
  isStaticInstance,
  isStaticSymbol,
  leafWrapChain,
  maskChainFor,
  maskContentRoot,
  maskDefParts,
  MASK_REGION,
  pathBounds,
  projectScenes,
  renderShapeToSvg,
  resolveAnchor,
  resolveBooleanRings,
  resolveTextPath,
  sampleFilters,
  sameWrapChain,
  sampleObject,
  scaledStrokeWidth,
  skinnedPath,
  symbolHasBoundText,
  symbolUsesFilters,
  symbolUsesMasks,
  hasWidthProfile,
  hasStrokeBrush,
  brushSource,
  brushStrokeSvg,
} from '@savig/engine';
import type { Asset, FilterPrimitive, InstanceLeaf, Project, SceneObject, BoxAsset, SymbolAsset, WrapRef } from '@savig/engine';
import { MissingAssetError } from '../errors';
import { defineSymbol } from './defineSymbol';

// SVG assets are defined once in <defs> and instanced via <use>, so multiple
// instances never duplicate (already-namespaced) internal ids. Vector shapes are
// inlined per object (their geometry animates per-frame, so a static def cannot
// capture them); the runtime updates the inner shape's attributes each frame.

/**
 * Render one scene's body and collect its def pieces, optionally scene-namespacing every
 * per-leaf id so two scenes' generated ids never collide in the shared <defs>.
 *
 * When `sceneId` is non-null, `renderId`, `clipId`, and `tintId` of every leaf are prefixed
 * with `"${sceneId}:"` — matching the runtime's `computeFrame` objectId `"<sceneId>:<renderId>"`.
 * Asset-keyed defs (`savig-asset-*`, `savig-sym-*`) derive from `assetId`, not `renderId`, and
 * stay global (unprefixed). The static-symbol `<use>` optimization is disabled for scenes
 * (full inlining instead) since per-scene namespacing makes `<use>` ids ambiguous.
 *
 * `sceneId === null` (single-scene path) keeps the optimization and produces output
 * byte-identical to the original `renderSvgDocument` body.
 */
export function renderSceneBody(
  project: Project,
  sceneId: string | null,
): { body: string; assetDefs: Map<string, string>; localDefs: string } {
  const assetsById = new Map(project.assets.map((a) => [a.id, a] as const));

  // flattenInstances is the single scene-walker (shared with computeFrame, so export == preview):
  // it already excludes hidden objects + group containers and expands symbol instances into
  // composite-id leaves with their composed transform/opacity. Each leaf becomes one body node.
  const leaves = flattenInstances(project, 0, { cameraDepth: true });

  // Scene-namespace every per-leaf id so two scenes' generated ids never collide in the shared
  // <defs>, AND so exported data-savig-object / gradient def ids match the runtime's computeFrame
  // objectId ("<sceneId>:<renderId>"). Asset-keyed defs (savig-asset/savig-sym) derive from assetId,
  // not renderId, so they stay global (unprefixed). sceneId===null (single-scene) => no change.
  const scoped = sceneId === null ? leaves : leaves.map((l) => ({
    ...l,
    renderId: `${sceneId}:${l.renderId}`,
    ...(l.clipId ? { clipId: `${sceneId}:${l.clipId}` } : {}),
    ...(l.tintId ? { tintId: `${sceneId}:${l.tintId}` } : {}),
    ...(l.maskOf ? { maskOf: `${sceneId}:${l.maskOf}` } : {}),
    ...(l.maskChain ? { maskChain: l.maskChain.map((id) => `${sceneId}:${id}`) } : {}),
    ...(l.wrapChain ? { wrapChain: l.wrapChain.map((r) => ({ ...r, id: `${sceneId}:${r.id}` })) } : {}),
  }));

  // Only VISIBLE, actually-drawn svg-asset leaves keep their symbol def — a def referenced
  // solely by hidden objects (incl. children of a hidden group, 45c) would be orphaned in
  // <defs>. Instanced svg-asset leaves are deduped by asset id.
  // Bitmap image assets (spec 2026-11-15-bitmap-import) share the svg-asset def + <use> path.
  const usedSvgIds = Array.from(
    new Set(scoped.map((l) => l.object.assetId).filter((id) => isBoxAsset(assetsById.get(id)))),
  ).sort();
  // assetDefs: assetId -> <symbol> def. Built in usedSvgIds (sorted) order so the single-scene
  // join is byte-identical to today's `defs`. The multi-scene caller (8b-2b) dedups across scenes.
  const assetDefs = new Map<string, string>();
  for (const assetId of usedSvgIds) assetDefs.set(assetId, defineSymbol(assetsById.get(assetId) as BoxAsset));

  // Clip-path defs for clipping symbol instances (slice 47e). Collect unique clipIds from
  // leaves; each leaf carries all needed info (clipTransform, clipWidth, clipHeight).
  // Emit one <clipPath> per unique clipId into <defs>.
  const clipPathDefs = buildClipPathDefs(scoped);

  const gradientDefs: string[] = [];
  const tintFilterDefs: string[] = [];
  // <path> defs for bound text-on-path objects (Task 2), keyed by renderId (savig-textpath-<id>).
  // Threaded alongside gradientDefs into buildStaticSymbolDef/renderSymbolObjects/renderLeaf so a
  // bound text inside a static-optimizable symbol's def still lands its def in the shared <defs>.
  const textPathDefs: string[] = [];

  // Static-symbol <use> optimization (slice 47g):
  // Pre-scan root-level objects to find static-optimizable symbol instances.
  // A root object is optimizable iff:
  //   - it references a symbol asset that is fully static (no keyframe animation anywhere in its subtree)
  //   - the instance itself carries no per-instance overrides (no symbolTime/symbolTimeTrack/tint/freezeFirstFrame)
  //   - the symbol asset has clip=false/absent (v1 deferral: clip+<use> composition deferred)
  //
  // Optimizable instances emit a <use href="#savig-sym-<assetId>"> in the body and a
  // <g id="savig-sym-<assetId>"> def once in <defs>. Their flattenInstances leaves are skipped.
  // Non-optimizable instances (animated, tinted, clipped, timed) fall through to the existing
  // full-inlining path unchanged.
  // DISABLED when sceneId !== null: per-scene namespacing makes <use> ids ambiguous; use full
  // inlining instead. The empty map means staticOptimizable.get() always returns undefined.
  const staticOptimizable = sceneId === null
    ? buildStaticOptimizableMap(project, assetsById)
    : new Map<string, StaticInstanceInfo>();
  // Static symbol defs: keyed by assetId. Populated lazily as instances are encountered.
  const staticSymDefs = new Map<string, string>();
  // Track which static instances have already emitted their <use> (a symbol instance's leaves
  // are contiguous in `leaves`, but the same instance can't appear twice in project.objects).
  const emittedStaticInsts = new Set<string>();

  // Build the body, grouping clipping leaves under their <g clip-path="url(#id)"> wrapper,
  // and tinted leaves under a <g filter="url(#tintId)"> wrapper (slice 47f).
  // flattenInstances emits leaves in zOrder (depth-first per symbol), so leaves belonging
  // to the same instance are contiguous. Collect each run and wrap it.
  // INVARIANT: all leaves of one symbol instance are always contiguous in the output because
  // flattenInstances processes each symbol's subtree depth-first before continuing to the
  // next root object. A future non-depth-first walk would need to re-sort by clipId/tintId first.
  // Mask layers (spec 2026-11-13): mask-CONTENT leaves render into <mask> defs (same renderLeaf,
  // so the runtime/SMIL/raster find them by data-savig-object and animate them like any node);
  // only drawn leaves go through the body loop. No masks anywhere => `drawn === scoped`, no mask
  // defs, no wrappers (parity).
  const maskContent = scoped.filter((l) => l.maskOf);
  const drawn = maskContent.length > 0 ? scoped.filter((l) => !l.maskOf) : scoped;
  const maskDefs = buildMaskDefs(maskContent, (l) => renderLeaf(l, assetsById, project, gradientDefs, textPathDefs));
  // Mask wrappers (outermost) are opened/closed with a stack as consecutive drawn leaves' mask
  // chains change, so nested chains nest and non-contiguous targets re-reference the same mask.
  // Filters share the same stack: each leaf's `wrapChain` interleaves masks and filters.
  const masks = new WrapperStack();
  const bodyParts: string[] = masks.out;
  const seenTintIds = new Set<string>();
  let i = 0;
  while (i < drawn.length) {
    const leaf = drawn[i];
    masks.enter(leafWrapChain(leaf));

    // Static-symbol optimization: detect leaves that belong to a static-optimizable instance.
    // A leaf from root-level instance "instId" has renderId = "instId/<leafId>" (slash-separated).
    // The top-level instance id is the first segment before the first slash.
    const slashIdx = leaf.renderId.indexOf('/');
    // No `@k` strip needed here: the repeater only expands PLAIN leaves (the walker's
    // symbol-instance branch never reads `o.repeat`), so a segment before the first '/'
    // — the instance prefix — can never carry a `@k` copy suffix.
    const topInstId = slashIdx >= 0 ? leaf.renderId.slice(0, slashIdx) : null;
    const staticInfo = topInstId !== null ? staticOptimizable.get(topInstId) : null;
    if (staticInfo !== undefined && staticInfo !== null) {
      if (!emittedStaticInsts.has(topInstId!)) {
        // First encounter: emit the <use> for this instance, then skip all its leaves.
        emittedStaticInsts.add(topInstId!);
        // Ensure the static symbol def is emitted once.
        if (!staticSymDefs.has(staticInfo.assetId)) {
          const defContent = buildStaticSymbolDef(
            assetsById.get(staticInfo.assetId) as SymbolAsset,
            assetsById,
            project,
            gradientDefs,
            textPathDefs,
          );
          staticSymDefs.set(staticInfo.assetId, defContent);
        }
        bodyParts.push(
          `<use data-savig-object="${escapeAttr(topInstId!)}" href="#savig-sym-${escapeAttr(staticInfo.assetId)}" ` +
          `transform="${staticInfo.transform}" opacity="${staticInfo.opacity}"/>`,
        );
      }
      // Skip all leaves of this instance (they're represented by the <use>).
      while (i < drawn.length && drawn[i].renderId.startsWith(topInstId! + '/')) i++;
      continue;
    }

    // Existing path: clip/tint run or plain leaf.
    // Determine clip and tint run boundaries. Both identifiers identify the same instance
    // run (they come from the same instance), so the loop collects by the most specific id.
    const runClipId = leaf.clipId;
    const runTintId = leaf.tintId;
    if (runClipId || runTintId) {
      // Collect all consecutive leaves sharing both ids.
      const run: InstanceLeaf[] = [];
      while (
        i < drawn.length &&
        drawn[i].clipId === runClipId &&
        drawn[i].tintId === runTintId &&
        sameWrapChain(leafWrapChain(drawn[i]), leafWrapChain(leaf))
      ) {
        run.push(drawn[i]);
        i++;
      }
      // Build leaf HTML
      const leafHtml = run.map((l) => renderLeaf(l, assetsById, project, gradientDefs, textPathDefs)).join('');
      // Wrap in clip if clipping
      let html = leafHtml;
      if (runClipId) {
        html = `<g clip-path="url(#${escapeAttr(runClipId)})">${html}</g>`;
      }
      // Wrap in tint filter if tinted
      if (runTintId) {
        if (!seenTintIds.has(runTintId)) {
          seenTintIds.add(runTintId);
          // Emit the filter def (feFlood + feComposite alpha-mask + feBlend multiply). color/amount
          // originate from SceneObject.tint (types.ts:191), unvalidated at load — escapeAttr both
          // (a crafted .savig must not be able to break out of these attribute values).
          const color = run[0].tintColor!;
          const amount = run[0].tintAmount!;
          tintFilterDefs.push(
            `<filter id="${escapeAttr(runTintId)}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">` +
            `<feFlood flood-color="${escapeAttr(color)}" flood-opacity="${escapeAttr(String(amount))}" result="flood"/>` +
            `<feComposite in="flood" in2="SourceGraphic" operator="in" result="tintLayer"/>` +
            `<feBlend in="SourceGraphic" in2="tintLayer" mode="multiply"/>` +
            `</filter>`,
          );
        }
        html = `<g filter="url(#${escapeAttr(runTintId)})">${html}</g>`;
      }
      bodyParts.push(html);
    } else {
      bodyParts.push(renderLeaf(leaf, assetsById, project, gradientDefs, textPathDefs));
      i++;
    }
  }

  // Merge static sym defs into the overall defs block. Sort by assetId for determinism.
  const staticDefsHtml = Array.from(staticSymDefs.keys())
    .sort()
    .map((id) => staticSymDefs.get(id)!)
    .join('');

  masks.enter(undefined); // close any still-open mask/filter wrappers
  const localDefs = `${staticDefsHtml}${clipPathDefs}${tintFilterDefs.join('')}${maskDefs}${masks.filterDefs.join('')}${gradientDefs.join('')}${textPathDefs.join('')}`;
  return { body: bodyParts.join(''), assetDefs, localDefs };
}

export function renderSvgDocument(project: Project, opts?: { viewBox?: string }): string {
  const { body, assetDefs, localDefs } = renderSceneBody(project, null);
  const defs = Array.from(assetDefs.values()).join('');
  const viewBox = opts?.viewBox ?? `0 0 ${fmt(project.meta.width)} ${fmt(project.meta.height)}`;
  // A camera (slice 8a) wraps the whole scene in one view-transform <g>; the runtime animates it.
  // Absent camera -> no wrapper -> byte-identical to pre-camera exports (parity).
  const cameraTransform = computeCameraTransform(project, 0);
  const wrapped = cameraTransform !== null
    ? `<g data-savig-camera transform="${cameraTransform}">${body}</g>`
    : body;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">` +
    `<defs>${defs}${localDefs}</defs>${wrapped}</svg>`
  );
}

/** Render a (possibly multi-scene) project to one self-contained SVG. Single-scene (no `scenes`)
 *  delegates to renderSvgDocument (byte-identical). Multi-scene: each scene becomes a
 *  <g data-savig-scene> (first visible, rest display:none), with scene-prefixed per-scene defs,
 *  globally-deduped asset defs, and a per-scene camera wrap. */
export function renderProjectDocument(project: Project, opts?: { viewBox?: string }): string {
  if (!project.scenes) return renderSvgDocument(project, opts);

  const assetDefsAll = new Map<string, string>(); // dedup by assetId across all scenes
  const localDefsParts: string[] = [];
  const sceneGroups: string[] = [];

  projectScenes(project).forEach((scene, i) => {
    const sceneView: Project = { ...project, objects: scene.objects, camera: scene.camera, scenes: undefined };
    const { body, assetDefs, localDefs } = renderSceneBody(sceneView, scene.id);
    for (const [id, def] of assetDefs) assetDefsAll.set(id, def);
    localDefsParts.push(localDefs);
    const cam = computeSceneCameraTransform(scene.camera, project.meta.width, project.meta.height, 0);
    const inner = cam !== null ? `<g data-savig-camera transform="${cam}">${body}</g>` : body;
    const hidden = i === 0 ? '' : ' style="display:none"';
    sceneGroups.push(`<g data-savig-scene="${escapeAttr(scene.id)}"${hidden}>${inner}</g>`);
  });

  const defs = Array.from(assetDefsAll.values()).join('') + localDefsParts.join('');
  const viewBox = opts?.viewBox ?? `0 0 ${fmt(project.meta.width)} ${fmt(project.meta.height)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><defs>${defs}</defs>${sceneGroups.join('')}</svg>`;
}

// ── Static-symbol optimization helpers (slice 47g) ──────────────────────────

/** Info needed to emit a `<use>` element for a static-optimizable instance. */
interface StaticInstanceInfo {
  assetId: string;
  /** The instance's composed world transform string (basePrefix + buildTransform(state)). */
  transform: string;
  /** The instance's effective opacity string. */
  opacity: string;
}

/** Scan root-level project.objects for static-optimizable symbol instances.
 *  Returns a Map<instanceId, StaticInstanceInfo> for every instance that:
 *  - references a SymbolAsset that is content-static (no animation anywhere in its subtree)
 *  - carries no per-instance overrides that would change its rendering (no symbolTime/tint/etc.)
 *  - is NOT clipped (asset.clip falsy) — v1 deferral
 *  Non-optimizable instances are omitted from the map.
 *
 *  NOTE: Only top-level (root-scene) objects are considered. Symbol instances nested inside
 *  another symbol's objects are handled by the outer symbol's def rendering (they get inlined
 *  into the outer def's content at t=0). */
function buildStaticOptimizableMap(
  project: Project,
  assetsById: Map<string, Asset>,
): Map<string, StaticInstanceInfo> {
  const result = new Map<string, StaticInstanceInfo>();
  const objectsById = new Map(project.objects.map((o) => [o.id, o] as const));
  for (const obj of project.objects) {
    if (obj.isGroup || obj.hidden) continue;
    const asset = assetsById.get(obj.assetId);
    if (!asset || asset.kind !== 'symbol') continue;
    // Skip clipped symbols (v1 deferral: clip + <use> composition not yet supported)
    if (asset.clip) continue;
    // 9-slice symbols draw nine clipped cells (roadmap 13), never a plain <use>.
    if (asset.scale9) continue;
    // Skip if the symbol's content has any animation
    if (!isStaticSymbol(asset, assetsById)) continue;
    // Skip if any object in the symbol's subtree (incl. nested symbols) has a bound textPath
    // (Task 2, text-on-path final review): buildStaticSymbolDef builds a symbol-LOCAL project,
    // so resolveTextPath would resolve a symbol-local binding inside the static def — while the
    // editor Stage and the runtime both sample with a ROOT-scoped project, fail that lookup, and
    // degrade to plain <text>. Falling through to full inlining (which uses the root project)
    // keeps export in sync with editor/runtime instead of producing a resolved <textPath> that
    // never appears in preview.
    if (symbolHasBoundText(asset, assetsById)) continue;
    // Skip if the instance carries any per-instance overrides
    if (!isStaticInstance(obj)) continue;
    // Skip if the object is hidden via ancestor group cascade
    if (isRenderHidden(obj, objectsById)) continue;
    // Skip masks, masked instances (incl. via a masked group) and symbols containing masks: their
    // leaves need the inlined path (mask content goes to a <mask> def, targets get wrappers).
    if (maskContentRoot(obj, objectsById) || maskChainFor(obj, objectsById).length > 0) continue;
    if (symbolUsesMasks(asset, assetsById as never)) continue;
    // Skip filtered instances (incl. via a filtered group) and symbols containing filters: the
    // filter wrapper and its animated def need the inlined path.
    if (hasActiveFilters(obj) || ownFilteredAncestor(obj, objectsById)) continue;
    if (symbolUsesFilters(asset, assetsById as never)) continue;
    // Skip instances under a frame-by-frame layer key: their leaves toggle `visibility` per frame
    // in the runtime, which needs the inlined per-leaf nodes (a single <use> has none to toggle).
    if (isExposedAt(obj, objectsById, 0) !== undefined) continue;
    // Camera depth (roadmap 16): a depth / attached layer's transform follows the camera per frame.
    if (project.camera && cameraLayerOf(obj, objectsById)) continue;
    // Layer parenting (roadmap 20): a follower moves with its parent per frame.
    if (followsInChain(project.objects, obj)) continue;
    // Compute the instance's world transform (same as instTransform in flattenInstances)
    const groupPrefix = groupTransformPrefix(project.objects, obj, 0, assetsById);
    const st = sampleObject(obj, 0);
    const instTransform = [groupPrefix, buildTransform(st, obj.anchorX, obj.anchorY)]
      .filter(Boolean)
      .join(' ');
    const opacity = fmt(st.opacity);
    result.set(obj.id, { assetId: asset.id, transform: instTransform, opacity });
  }
  return result;
}

/** Render the content of a static symbol asset into a `<g id="savig-sym-<assetId>">` def string.
 *  Walks the symbol's own objects at t=0 with no external prefix, collecting gradient defs as
 *  a side effect. Nested symbol instances inside the def are inlined recursively (since the whole
 *  subtree is static, this produces a stable, fully-resolved snapshot).
 *
 *  The coordinate space of the `<g>` is the symbol's local space (origin at symbol's (0,0)).
 *  Each instance's `<use>` element carries the instance world transform, placing this content
 *  correctly in the scene. */
function buildStaticSymbolDef(
  asset: SymbolAsset,
  assetsById: Map<string, Asset>,
  project: Project,
  gradientDefs: string[],
  textPathDefs: string[],
): string {
  const parts: string[] = [];
  // IMPORTANT: Pass a localProject scoped to the symbol's own objects so that
  // resolveBooleanRings (called from renderLeaf for boolean nodes) finds operand ids
  // in the symbol-local scene rather than the root project.objects. Without this,
  // boolean objects inside a static symbol would render as empty paths. Same reasoning
  // applies to a bound text's textPath.pathObjectId (Task 2): it resolves within this
  // symbol-local objects list, not the root scene.
  const localProject: Project = { ...project, objects: asset.objects };
  renderSymbolObjects(asset.objects, assetsById, localProject, gradientDefs, textPathDefs, '', '', 1, new Set([asset.id]), parts);
  return `<g id="savig-sym-${escapeAttr(asset.id)}">${parts.join('')}</g>`;
}

/** Walk a symbol's objects at t=0, rendering each drawable leaf.
 *  Mirrors the core logic of flattenInstances' `walk` closure but:
 *  - Uses object ids directly (no instance-prefix composition — the def's renderId is local)
 *  - Operates at t=0 (static snapshot)
 *  - Recursively inlines nested symbol instances (their content appears in the def)
 *  - Does NOT handle clip/tint (static symbols must not be clipped/tinted to be optimizable)
 *
 *  `basePrefix` is the composed ancestor transform prefix within this def's local space.
 *  `idPrefix` is the composed ancestor id prefix (for the renderId of leaves within the def).
 *  `opacity` is the composed ancestor opacity factor.
 *  `visitedSymbols` is a cycle guard (same semantics as flattenInstances' visited Set).
 *  `localProject` must have `objects` set to the current symbol's own objects[] so that
 *  resolveBooleanRings resolves operand ids correctly within the symbol-local scene. */
function renderSymbolObjects(
  objects: SceneObject[],
  assetsById: Map<string, Asset>,
  localProject: Project,
  gradientDefs: string[],
  textPathDefs: string[],
  basePrefix: string,
  idPrefix: string,
  opacity: number,
  visitedSymbols: Set<string>,
  out: string[],
): void {
  const objectsById = new Map(objects.map((o) => [o.id, o] as const));
  const ordered = objects
    .map((o, idx) => ({ o, idx }))
    .sort((a, b) => a.o.zOrder - b.o.zOrder || a.idx - b.idx);
  for (const { o } of ordered) {
    if (o.isGroup) continue; // group transforms compose via groupTransformPrefix
    if (isRenderHidden(o, objectsById)) continue;
    const gPrefix = groupTransformPrefix(objects, o, 0, assetsById);
    const fullPrefix = [basePrefix, gPrefix].filter(Boolean).join(' ');
    const renderId = idPrefix ? `${idPrefix}/${o.id}` : o.id;
    const asset = assetsById.get(o.assetId);
    if (asset && asset.kind === 'symbol') {
      // Nested symbol instance inside the def: inline its content (cycle-guarded).
      if (visitedSymbols.has(asset.id)) continue;
      const st = sampleObject(o, 0);
      const instTransform = [fullPrefix, buildTransform(st, o.anchorX, o.anchorY)]
        .filter(Boolean)
        .join(' ');
      const nextVisited = new Set(visitedSymbols);
      nextVisited.add(asset.id);
      // Scope the localProject to the nested symbol's objects so that boolean resolution
      // within the nested symbol's scene finds operands in the correct local list.
      const nestedProject: Project = { ...localProject, objects: asset.objects };
      renderSymbolObjects(
        asset.objects,
        assetsById,
        nestedProject,
        gradientDefs,
        textPathDefs,
        instTransform,
        renderId,
        opacity * st.opacity,
        nextVisited,
        out,
      );
    } else {
      // Drawable leaf: render using the same logic as renderLeaf but with a synthetic leaf.
      // localProject.objects is the current symbol's own objects[], ensuring resolveBooleanRings
      // finds operand ids in the symbol-local scene (not the root scene).
      const syntheticLeaf: InstanceLeaf = {
        renderId,
        object: o,
        transformPrefix: fullPrefix,
        opacityFactor: opacity,
        localTime: 0,
      };
      out.push(renderLeaf(syntheticLeaf, assetsById, localProject, gradientDefs, textPathDefs));
    }
  }
}

/** True iff a group ancestor of `obj` carries an active filter. */
function ownFilteredAncestor(obj: SceneObject, objectsById: Map<string, SceneObject>): boolean {
  const seen = new Set<string>([obj.id]);
  let pid = obj.parentId;
  while (pid && !seen.has(pid)) {
    seen.add(pid);
    const p = objectsById.get(pid);
    if (!p?.isGroup) return false;
    if (hasActiveFilters(p)) return true;
    pid = p.parentId;
  }
  return false;
}

/** Serialize filter primitives (attribute values escaped). Shared by the export and SMIL paths. */
export function filterPrimitivesToSvg(prims: FilterPrimitive[]): string {
  return prims
    .map((p) => {
      const attrs = Object.entries(p.attrs).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
      return p.children && p.children.length > 0
        ? `<${p.tag}${attrs}>${filterPrimitivesToSvg(p.children)}</${p.tag}>`
        : `<${p.tag}${attrs}/>`;
    })
    .join('');
}

/** One `<filter>` def for a filter wrap ref, sampled at the ref's local time. Carries
 *  `data-savig-object` = its id so the runtime and SMIL find it like any animated node. */
export function filterDefSvg(ref: Extract<WrapRef, { kind: 'filter' }>): string {
  const id = escapeAttr(ref.id);
  const attrs = Object.entries(FILTER_ELEMENT_ATTRS).map(([k, v]) => ` ${k}="${v}"`).join('');
  return `<filter id="${id}" data-savig-object="${id}"${attrs}>${filterPrimitivesToSvg(filterPrimitives(sampleFilters(ref.owner, ref.time)))}</filter>`;
}

/** Opens/closes `<g mask="url(#id)">` / `<g filter="url(#id)">` wrappers as consecutive body
 *  pieces' wrap chains change. `out` collects the body; call `enter(chain)` before pushing each
 *  piece, and `enter(undefined)` at the end to close everything. Filter defs are collected (once
 *  per id) into `filterDefs`. With no chains anywhere it never writes a wrapper (parity). */
class WrapperStack {
  readonly out: string[] = [];
  readonly filterDefs: string[] = [];
  private readonly seenFilters = new Set<string>();
  private open: WrapRef[] = [];
  enter(chain: WrapRef[] | undefined): void {
    const want = chain ?? [];
    let common = 0;
    while (
      common < this.open.length && common < want.length &&
      this.open[common].kind === want[common].kind && this.open[common].id === want[common].id
    ) common++;
    while (this.open.length > common) {
      this.open.pop();
      this.out.push('</g>');
    }
    for (let k = common; k < want.length; k++) {
      const ref = want[k];
      this.open.push(ref);
      if (ref.kind === 'filter') {
        if (!this.seenFilters.has(ref.id)) {
          this.seenFilters.add(ref.id);
          this.filterDefs.push(filterDefSvg(ref));
        }
        this.out.push(`<g filter="url(#${escapeAttr(ref.id)})">`);
      } else if (ref.kind === 'blend') {
        // Blend modes (spec 2026-11-15-blend-modes): the wrapped run composites as one, then blends.
        this.out.push(`<g style="mix-blend-mode:${escapeAttr(ref.mode)}">`);
      } else {
        this.out.push(`<g mask="url(#${escapeAttr(ref.id)})">`);
      }
    }
  }
}

/** One `<mask>` per unique `maskOf` id, holding its content leaves in draw order. Alpha masks
 *  (Flash masks reveal by AREA, not colour); userSpaceOnUse with a huge region so the mask is
 *  never cropped — its content carries the same transforms as the drawn leaves it masks, and the
 *  referencing `<g>` wrapper has no transform of its own. */
function buildMaskDefs(content: InstanceLeaf[], render: (l: InstanceLeaf) => string): string {
  if (content.length === 0) return '';
  const byId = new Map<string, { style: InstanceLeaf['maskStyle']; parts: string[] }>();
  for (const l of content) {
    const entry = byId.get(l.maskOf!) ?? { style: l.maskStyle, parts: [] };
    entry.parts.push(render(l));
    byId.set(l.maskOf!, entry);
  }
  const r = MASK_REGION;
  const region = `maskUnits="userSpaceOnUse" x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}"`;
  const rect = (fill: string, extra = '') => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="${fill}"${extra}/>`;
  let out = '';
  for (const [id, { style, parts }] of byId) {
    // Mask modes (spec 2026-11-14-mask-modes): alpha / luminance, and inverted via a wrapper mask.
    for (const d of maskDefParts(id, style)) {
      const body = d.content ? parts.join('') : rect('#fff') + rect('#000', ` mask="url(#${escapeAttr(d.srcId!)})"`);
      out += `<mask id="${escapeAttr(d.id)}" ${region} mask-type="${d.type}">${body}</mask>`;
    }
  }
  return out;
}

/** Build <clipPath> def strings for all unique clipIds found in `leaves`.
 *  Each clipPath contains a rect [0,0,W,H] with the instance's world transform,
 *  positioned in the same coordinate space as the symbol's content (userSpaceOnUse). */
function buildClipPathDefs(leaves: InstanceLeaf[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const leaf of leaves) {
    if (leaf.clipId && !seen.has(leaf.clipId)) {
      seen.add(leaf.clipId);
      // clipTransform is engine-derived (buildTransform's numeric-only output today) but is
      // escaped here regardless, for defense in depth — same discipline as the tint filter def.
      const transform = leaf.clipTransform ? ` transform="${escapeAttr(leaf.clipTransform)}"` : '';
      // A 9-slice cell clip (roadmap 13) follows the instance's scale: the runtime finds its rect
      // by data-savig-object and updates the transform every frame.
      const live = leaf.clipLive ? ` data-savig-object="${escapeAttr(leaf.clipId)}"` : '';
      parts.push(
        `<clipPath id="${escapeAttr(leaf.clipId)}" clipPathUnits="userSpaceOnUse">` +
        `<rect x="0" y="0" width="${fmt(leaf.clipWidth!)}" height="${fmt(leaf.clipHeight!)}"${transform}${live}/>` +
        `</clipPath>`,
      );
    }
  }
  return parts.join('');
}

/** Render one InstanceLeaf to an SVG string, collecting gradient defs as a side effect. */
function renderLeaf(
  leaf: InstanceLeaf,
  assetsById: Map<string, Asset>,
  project: Project,
  gradientDefs: string[],
  textPathDefs: string[],
): string {
  const obj = leaf.object;
  const asset = assetsById.get(obj.assetId);
  if (!asset) {
    throw new MissingAssetError(`Missing asset "${obj.assetId}" referenced by object "${obj.id}".`);
  }
  const state = sampleObject(obj, leaf.localTime, asset.kind === 'vector' ? asset.primitive : undefined);
  const groupPrefix = leaf.transformPrefix; // composed: ancestor instances + in-scene groups
  // Frame-by-frame (spec 2026-11-07): a leaf whose frame-layer key is not on screen at t=0 starts
  // hidden so first paint / no-JS views are correct; the runtime then toggles `visibility` per
  // frame. '' for every non-frame-controlled (or t=0-exposed) leaf => byte-identical parity.
  const opacity = fmt(state.opacity * leaf.opacityFactor);
  const vis = leaf.exposed === false ? ' visibility="hidden"' : '';
  if (asset.kind === 'vector') {
    // A gradient paint is a <defs> element referenced via fill/stroke="url(#id)".
    // Emit it into the top-level <defs> (the shape stays the <g>'s only child,
    // so the runtime's firstElementChild lookup is unaffected). An animated
    // gradient track's t=0 sample wins over the static asset gradient (export-at-0,
    // like shapeTrack/colorTracks); the runtime then animates the def. Ids are keyed
    // by renderId so two instances of one symbol never collide.
    // A bitmap fill (roadmap 18) is a <pattern> under the fill gradient's id and wins over it.
    const bitmap = resolveBitmapFill(asset, assetsById);
    const fillGrad = bitmap ? undefined : state.fillGradient ?? asset.style.fillGradient;
    const strokeGrad = state.strokeGradient ?? asset.style.strokeGradient;
    if (bitmap) {
      gradientDefs.push(bitmapFillToSvg(`savig-grad-${leaf.renderId}-fill`, bitmap.fill, bitmap.image));
    } else if (fillGrad) {
      gradientDefs.push(gradientToSvg(`savig-grad-${leaf.renderId}-fill`, fillGrad));
    }
    if (strokeGrad) {
      gradientDefs.push(gradientToSvg(`savig-grad-${leaf.renderId}-stroke`, strokeGrad));
    }
    // For a morphed path, the initial DOM must be frame 0 of the morph (the runtime then
    // animates `d`); a LIVE boolean is the time-0 clip of its operands; else the static base.
    const boolRings = obj.boolean ? resolveBooleanRings(project, obj, 0) : null;
    // resolveBooleanRings returns rings of >=3 nodes or [] — so boolRings[0] is a valid path
    // or undefined (degenerate); undefined -> renderShapeToSvg returns '' -> empty placeholder below.
    const basePath = asset.shapeType === 'path' ? state.path ?? asset.path : undefined;
    const framePath = obj.boolean
      ? boolRings![0]
      : basePath && obj.skin ? skinnedPath(project.objects, obj, basePath, 0) : basePath && obj.pinWarp ? warpedPath(obj, basePath, 0) : basePath;
    // The pivot comes from the UNDEFORMED outline (a skin cancels the drawing's own transform
    // against that same pivot), matching the runtime.
    const pathBox = (obj.skin || obj.pinWarp) && basePath ? pathBounds(basePath) : framePath ? pathBounds(framePath) : undefined;
    const { anchorX, anchorY } = resolveAnchor(obj, state, asset.shapeType, pathBox);
    const transform = (groupPrefix ? groupPrefix + ' ' : '') + buildTransform(state, anchorX, anchorY);
    // Stroke scale mode (roadmap 19): the frame-0 width, as computeFrame writes it each frame.
    // Art / pattern brush (roadmap 20): a missing drawing falls back to the plain stroke.
    const brushSrc = asset.shapeType === 'path' && !obj.boolean && hasStrokeBrush(asset.style) ? brushSource(project.assets, asset.style.strokeBrush.assetId) : null;
    const brush = brushSrc && asset.style.strokeBrush ? { brush: asset.style.strokeBrush, source: brushSrc } : undefined;
    const scaledWidth = asset.style.strokeScale && !obj.boolean && !hasWidthProfile(asset.style) && !brush ? scaledStrokeWidth(asset.style, transform) : undefined;
    let shape = renderShapeToSvg(
      asset.shapeType,
      state.geometry ?? {},
      scaledWidth !== undefined ? { ...asset.style, strokeWidth: scaledWidth } : asset.style,
      framePath,
      leaf.renderId,
      { fill: !!fillGrad || !!bitmap, stroke: !!strokeGrad },
      state.strokeDashoffset,
      obj.boolean ? boolRings!.slice(1) : asset.shapeType === 'path' ? asset.compoundRings : undefined,
      !!obj.boolean, // forceEvenOdd: a boolean's path always carries evenodd (holes may appear mid-animation)
      state.trim,
      brush,
    );
    // A boolean (or morphed) path whose initial shape is empty still needs a <path> child so
    // the runtime can animate `d` once the clip is non-empty (the runtime updates
    // firstElementChild). Static empty paths keep rendering nothing.
    if (!shape && asset.shapeType === 'path' && (obj.boolean || (obj.shapeTrack && obj.shapeTrack.length > 0))) {
      shape = obj.boolean
        ? '<path fill-rule="evenodd" d=""/>'
        : brush
          ? `<path d="" stroke="none"/>${brushStrokeSvg({ nodes: [], closed: false }, brush.brush, brush.source)}`
          : hasWidthProfile(asset.style)
          ? `<path d="" stroke="none"/><path data-savig-width="" d="" fill="${escapeAttr(asset.style.stroke)}"/>`
          : '<path d=""/>';
    }
    return `<g data-savig-object="${escapeAttr(leaf.renderId)}" transform="${transform}" opacity="${opacity}"${vis}>${shape}</g>`;
  }
  if (asset.kind === 'text') {
    const { anchorX, anchorY } = resolveAnchor(obj, state, undefined);
    const transform = (groupPrefix ? groupPrefix + ' ' : '') + buildTransform(state, anchorX, anchorY);
    const strokeAttr = asset.stroke && asset.stroke !== 'none' ? ` stroke="${escapeAttr(asset.stroke)}" stroke-width="${fmt(asset.strokeWidth ?? 1)}"` : '';
    const fontFamily = asset.fontFamily ? ` font-family="${escapeAttr(asset.fontFamily)}"` : '';
    const anchorAttr = asset.textAnchor ? ` text-anchor="${escapeAttr(asset.textAnchor)}"` : '';
    // text-before-edge baseline so base.y is the TOP of the text (consistent with the editor).
    // Text-on-path (Task 2): a bound + resolvable textPath swaps the plain <text> for a
    // <textPath>-wrapped one and pulls its own transform (identity — the bound path's worldD
    // already carries the target's FULL world transform chain). Dangling/live-boolean/non-path
    // targets fall back to resolveTextPath returning null -> today's markup, byte-identical.
    const resolvedTextPath = resolveTextPath(project, obj, 0);
    // Per-character animation (spec 2026-11-16-text-animator): one tspan per unit, posed at t=0
    // (the runtime / SMIL / CSS take it from there).
    const body = obj.textAnimator ? textAnimatorMarkup(obj.textAnimator, asset.content, leaf.localTime) : escapeAttr(asset.content);
    if (resolvedTextPath) {
      const pathId = `savig-textpath-${leaf.renderId}`;
      textPathDefs.push(
        `<path id="${escapeAttr(pathId)}" d="${escapeAttr(resolvedTextPath.worldD)}" pathLength="1" fill="none"/>`,
      );
      const t =
        `<text x="0" y="0" font-size="${fmt(asset.fontSize)}"${fontFamily} fill="${escapeAttr(asset.fill)}"${strokeAttr}${anchorAttr} dominant-baseline="text-before-edge">` +
        `<textPath href="#${escapeAttr(pathId)}" startOffset="${fmt(resolvedTextPath.startOffset)}">${body}</textPath></text>`;
      return `<g data-savig-object="${escapeAttr(leaf.renderId)}" opacity="${opacity}"${vis}>${t}</g>`;
    }
    // Rich text (roadmap 17): wrapped lines, paragraphs, alignment and per-character styles from
    // the shared engine layout. Plain texts keep the one-line markup above byte for byte.
    // A dynamic / input field (roadmap 17) shows its initial text in a static document; the player
    // and the editor's preview fill it live (runtime applyTextFields).
    const t = asset.field
      ? richTextElement(withFieldDisplay(asset, textFieldDisplay(asset, initialTextFieldVars(project))), undefined, leaf.localTime, measureTextRun)
      : isRichText(asset)
      ? richTextElement(asset, obj.textAnimator, leaf.localTime, measureTextRun)
      : `<text x="0" y="0" font-size="${fmt(asset.fontSize)}"${fontFamily} fill="${escapeAttr(asset.fill)}"${strokeAttr}${anchorAttr} dominant-baseline="text-before-edge">${body}</text>`;
    return `<g data-savig-object="${escapeAttr(leaf.renderId)}" transform="${transform}" opacity="${opacity}"${vis}>${t}</g>`;
  }
  if (!isBoxAsset(asset)) {
    throw new MissingAssetError(`Object "${obj.id}" references non-visual asset "${obj.assetId}".`);
  }
  const { anchorX, anchorY } = resolveAnchor(obj, state, undefined);
  const transform = (groupPrefix ? groupPrefix + ' ' : '') + buildTransform(state, anchorX, anchorY);
  return `<use data-savig-object="${escapeAttr(leaf.renderId)}" href="#savig-asset-${escapeAttr(obj.assetId)}" transform="${transform}" opacity="${opacity}"${vis}/>`;
}

