/** Machine-checkable "is this short sane?" pass — the failure modes an agent hits while authoring.
 *  Pure; returns issues rather than throwing, so an agent can render the list and self-correct. */
import { FILTER_PARAMS, RAMP_FILTER_KINDS, filterTrackKey, isFilterKind, CAMERA_DEPTH_MAX, CAMERA_DEPTH_MIN, MAX_SKEW, canWiggle, isButtonState, isBlendMode, isTextAnimator, isModifierTarget, isPropertyModifier, modifierTrack, parseFilterModifierKey, isGuideInTree, maskContentRoot, isRenderHidden, parse, projectScenes, computeProjectDuration, resolveMaskTarget, symbolContains, isTextField, textFieldPlaceholders, validTextBreaks, TEXT_ALIGNS, STROKE_SCALE_MODES, unnamedButtons, clipLabelTime, isSafeScriptUrl, transformParentOf } from '@savig/engine';
import { isSafeImageDataUrl } from '@savig/services';
import type { Behavior, BehaviorAction, DataAsset, Camera, CameraAxis, Expr, Project, Scene, SceneObject, Transform2D, TimeMarker } from '@savig/engine';

export interface ValidationIssue {
  severity: 'error' | 'warn';
  code: string;
  message: string;
  objectId?: string;
}

const KF_EPS = 1e-6;

interface SceneCtx { assetIds: Set<string>; width: number; height: number; duration: number; }

/** Ids must be unique within a scene (or symbol), and parent links must not loop: a repeated id
 *  makes parent and mask links ambiguous, and a loop never reaches the top (roadmap 15 slice 4). */
function validateObjectIdentity(objects: SceneObject[], issues: ValidationIssue[], where = ''): void {
  const counts = new Map<string, number>();
  for (const o of objects) counts.set(o.id, (counts.get(o.id) ?? 0) + 1);
  for (const [id, n] of counts) {
    if (n > 1) issues.push({ severity: 'error', code: 'duplicate-object-id', message: `${n} objects${where} share the id "${id}"; give each a unique id`, objectId: id });
  }
  const parentOf = new Map(objects.map((o) => [o.id, o.parentId] as const));
  for (const o of objects) {
    const seen = new Set<string>([o.id]);
    for (let p = o.parentId; p !== undefined; p = parentOf.get(p)) {
      if (seen.has(p)) {
        issues.push({ severity: 'error', code: 'parent-cycle', message: `object "${o.id}"${where} is its own ancestor (parent chain loops through "${p}")`, objectId: o.id });
        break;
      }
      seen.add(p);
    }
  }
  // Layer parenting (roadmap 20): a follow names another object here, on a top-level object, and
  // never loops back through the follower.
  const ids = new Set(objects.map((o) => o.id));
  for (const o of objects) {
    if (o.followId === undefined) continue;
    if (o.followId === o.id || !ids.has(o.followId)) {
      issues.push({ severity: 'error', code: 'follow-missing', message: `object "${o.id}"${where} follows "${o.followId}", which is ${o.followId === o.id ? 'itself' : 'not in this list'} (ignored)`, objectId: o.id });
      continue;
    }
    if (o.parentId) {
      issues.push({ severity: 'warn', code: 'follow-grouped', message: `object "${o.id}"${where} is in a group, so its follow of "${o.followId}" is ignored (make the group follow instead)`, objectId: o.id });
      continue;
    }
    const seen = new Set<string>();
    for (let cur = transformParentOf(objects, o); cur && !seen.has(cur.id); cur = transformParentOf(objects, cur)) {
      if (cur.id === o.id) {
        issues.push({ severity: 'error', code: 'follow-loop', message: `object "${o.id}"${where} follows "${o.followId}", which leads back to it (the loop is cut)`, objectId: o.id });
        break;
      }
      seen.add(cur.id);
    }
  }
}

function validateSceneObjects(objects: SceneObject[], ctx: SceneCtx, issues: ValidationIssue[]): void {
  const { assetIds, width, height, duration } = ctx;
  const objectIds = new Set(objects.map((o) => o.id));
  validateObjectIdentity(objects, issues);
  for (const o of objects) {
    if (!o.isGroup && o.assetId && !assetIds.has(o.assetId)) {
      issues.push({ severity: 'error', code: 'dangling-asset', message: `object "${o.id}" references missing asset "${o.assetId}"`, objectId: o.id });
    }
    if (o.parentId && !objectIds.has(o.parentId)) {
      issues.push({ severity: 'error', code: 'dangling-parent', message: `object "${o.id}" references missing parent "${o.parentId}"`, objectId: o.id });
    }
    for (const [k, v] of Object.entries(o.base) as [keyof Transform2D, number][]) {
      if (!Number.isFinite(v)) {
        issues.push({ severity: 'error', code: 'non-finite-transform', message: `object "${o.id}" base.${k} is not finite`, objectId: o.id });
      }
    }
    for (const k of ['skewX', 'skewY'] as const) {
      const v = o.base[k];
      const keyed = (o.tracks[k] ?? []).map((kf) => kf.value);
      if ([...(v !== undefined ? [v] : []), ...keyed].some((x) => Number.isFinite(x) && Math.abs(x) > MAX_SKEW)) {
        issues.push({ severity: 'warn', code: 'skew-clamped', message: `object "${o.id}" ${k} goes past ±${MAX_SKEW}° and is clamped there`, objectId: o.id });
      }
    }
    if (o.base.x <= -width || o.base.x >= width * 2 || o.base.y <= -height || o.base.y >= height * 2) {
      issues.push({ severity: 'warn', code: 'off-artboard', message: `object "${o.id}" base position (${o.base.x}, ${o.base.y}) is well outside the ${width}×${height} artboard`, objectId: o.id });
    }
    if (o.repeat) {
      const { count, dx, dy, rotate, scale, stagger } = o.repeat;
      if (!Number.isInteger(count) || count < 2 || count > 64) {
        issues.push({ severity: 'error', code: 'repeat-count-out-of-range', message: `object "${o.id}" repeat.count ${count} is not an integer in [2, 64]`, objectId: o.id });
      }
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(rotate)) {
        issues.push({ severity: 'error', code: 'repeat-non-finite', message: `object "${o.id}" repeat has a non-finite dx/dy/rotate`, objectId: o.id });
      }
      if (!Number.isFinite(scale) || scale < 0.01 || scale > 100) {
        issues.push({ severity: 'error', code: 'repeat-scale-out-of-range', message: `object "${o.id}" repeat.scale ${scale} is not in [0.01, 100]`, objectId: o.id });
      }
      if (!Number.isFinite(stagger) || stagger < 0) {
        issues.push({ severity: 'error', code: 'repeat-stagger-invalid', message: `object "${o.id}" repeat.stagger ${stagger} must be finite and >= 0`, objectId: o.id });
      }
    }
    for (const [prop, track] of Object.entries(o.tracks)) {
      if (!track || track.length === 0) continue;
      if (track.length === 1) {
        issues.push({ severity: 'warn', code: 'single-keyframe', message: `object "${o.id}" track "${prop}" has a single keyframe (no animation — use the base transform instead)`, objectId: o.id });
      }
      for (const kf of track) {
        if (!Number.isFinite(kf.value)) {
          issues.push({ severity: 'error', code: 'non-finite-keyframe', message: `object "${o.id}" track "${prop}" has a non-finite keyframe value`, objectId: o.id });
        }
        if (kf.time > duration + KF_EPS) {
          issues.push({ severity: 'warn', code: 'keyframe-past-duration', message: `object "${o.id}" track "${prop}" has a keyframe at ${kf.time}s, past the duration ${duration}s`, objectId: o.id });
        }
        if (kf.time < -KF_EPS) {
          issues.push({ severity: 'error', code: 'negative-keyframe-time', message: `object "${o.id}" track "${prop}" has a keyframe at negative time ${kf.time}s`, objectId: o.id });
        }
      }
    }
  }
}

/** Filters (roadmap 17, spec 2026-12-15-bevel-gradient-filters): unknown kinds are skipped when
 *  rendering (error); a static or keyed param outside its range is clamped (warn); a malformed
 *  ramp falls back to the default (error). */
function validateFilters(objects: SceneObject[], issues: ValidationIssue[]): void {
  for (const o of objects) {
    for (const f of o.filters ?? []) {
      if (!isFilterKind(f.kind)) {
        issues.push({ severity: 'error', code: 'filter-kind-unknown', message: `object "${o.id}" filter "${f.id}" has an unknown kind "${String(f.kind)}" (skipped)`, objectId: o.id });
        continue;
      }
      for (const [name, spec] of Object.entries(FILTER_PARAMS[f.kind])) {
        const values = [f.params?.[name], ...(o.filterTracks?.[filterTrackKey(f.id, name)] ?? []).map((k) => k.value)].filter((v): v is number => typeof v === 'number');
        const out = values.find((v) => !(v >= spec.min && v <= spec.max));
        if (out !== undefined) {
          issues.push({ severity: 'warn', code: 'filter-param-range', message: `object "${o.id}" ${f.kind} "${f.id}" ${name} ${out} is outside ${spec.min}..${spec.max} (clamped)`, objectId: o.id });
        }
      }
      if (f.ramp !== undefined) {
        const ok = RAMP_FILTER_KINDS.includes(f.kind) && Array.isArray(f.ramp) && f.ramp.length >= 2 && f.ramp.length <= 32 &&
          f.ramp.every((st) => st && typeof st.color === 'string' && st.offset >= 0 && st.offset <= 1 && (st.opacity === undefined || (st.opacity >= 0 && st.opacity <= 1)));
        if (!ok) issues.push({ severity: 'error', code: 'filter-ramp-invalid', message: `object "${o.id}" ${f.kind} "${f.id}" has an invalid ramp (needs 2..32 stops, offsets and opacity in 0..1; the default is used)`, objectId: o.id });
      }
    }
  }
}

/** Property modifiers (spec 2026-11-16-property-modifiers). Malformed entries are dropped on load
 *  (error); a loop needs at least two keys at different times to repeat (warn: no effect). */
function validateModifiers(objects: SceneObject[], issues: ValidationIssue[]): void {
  for (const o of objects) {
    for (const [prop, m] of Object.entries(o.modifiers ?? {})) {
      if (!isModifierTarget(prop) || !isPropertyModifier(m) || (m.wiggle && !canWiggle(prop))) {
        issues.push({ severity: 'error', code: 'modifier-invalid', message: `object "${o.id}" has an invalid modifier on "${prop}"`, objectId: o.id });
        continue;
      }
      const f = parseFilterModifierKey(prop);
      if (f && !o.filters?.some((x) => x.id === f.filterId)) {
        issues.push({ severity: 'warn', code: 'modifier-target-missing', message: `object "${o.id}" has a modifier on "${prop}" but no filter "${f.filterId}" (no effect)`, objectId: o.id });
        continue;
      }
      if ((prop === 'trimStart' || prop === 'trimEnd' || prop === 'trimOffset') && !o.trim) {
        issues.push({ severity: 'warn', code: 'modifier-target-missing', message: `object "${o.id}" has a modifier on "${prop}" but no trim path (no effect)`, objectId: o.id });
        continue;
      }
      if (prop === 'motionProgress' && !o.motionPath?.progress.length) {
        issues.push({ severity: 'warn', code: 'modifier-target-missing', message: `object "${o.id}" has a modifier on "${prop}" but no paced motion path (no effect)`, objectId: o.id });
        continue;
      }
      const track = modifierTrack(o, prop);
      if (m.loop && !(track && track.length >= 2 && track[track.length - 1].time > track[0].time)) {
        issues.push({ severity: 'warn', code: 'modifier-loop-no-keys', message: `object "${o.id}" loops "${prop}" but it has fewer than two keys (no effect)`, objectId: o.id });
      }
    }
  }
}

/** Per-character text animation (spec 2026-11-16-text-animator): only on text, well-formed. */
function validateTextAnimators(project: Project, objects: SceneObject[], issues: ValidationIssue[]): void {
  for (const o of objects) {
    if (!o.textAnimator) continue;
    if (!isTextAnimator(o.textAnimator)) {
      issues.push({ severity: 'error', code: 'text-animator-invalid', message: `object "${o.id}" has a malformed text animation`, objectId: o.id });
    } else if (!isTextObject(project, o)) {
      issues.push({ severity: 'warn', code: 'text-animator-not-text', message: `object "${o.id}" has a text animation but is not a text object (no effect)`, objectId: o.id });
    }
  }
}

/** Rich text and fields (roadmap 17, spec 2026-12-15-rich-text-design): asset-level checks. */
function validateRichTexts(project: Project, issues: ValidationIssue[]): void {
  const inputVars = new Map<string, string>();
  for (const a of project.assets) {
    if (a.kind !== 'text') continue;
    const where = `text "${a.id}"`;
    const n = Array.from(a.content).length;
    if (a.width !== undefined && !(typeof a.width === 'number' && a.width > 0 && Number.isFinite(a.width))) {
      issues.push({ severity: 'error', code: 'text-width-invalid', message: `${where} has an invalid wrap width (must be > 0)` });
    }
    if (a.align !== undefined && !TEXT_ALIGNS.includes(a.align)) {
      issues.push({ severity: 'error', code: 'text-align-invalid', message: `${where} has an unknown align "${String(a.align)}"` });
    } else if (a.align === 'justify' && a.width === undefined) {
      issues.push({ severity: 'warn', code: 'text-justify-no-width', message: `${where} is justified but has no wrap width (renders left-aligned)` });
    }
    if (a.styles !== undefined) {
      const bad = !Array.isArray(a.styles) || a.styles.some((r) => !r || !Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start < 0 || r.end > n || r.start >= r.end);
      if (bad) issues.push({ severity: 'error', code: 'text-styles-invalid', message: `${where} has style ranges outside its ${n} characters` });
    }
    if (a.width !== undefined && a.breaks !== undefined && !validTextBreaks(a.breaks, n)) {
      issues.push({ severity: 'error', code: 'text-breaks-invalid', message: `${where} has malformed line breaks (re-bake with bakeTextBreaks)` });
    }
    if (a.field === undefined) continue;
    if (!isTextField(a.field)) {
      issues.push({ severity: 'error', code: 'text-field-invalid', message: `${where} has a malformed field` });
      continue;
    }
    if (a.field.kind === 'dynamic' && textFieldPlaceholders(a.content).length === 0) {
      issues.push({ severity: 'warn', code: 'text-field-no-placeholders', message: `${where} is a dynamic field with no {name} placeholders (shows its text unchanged)` });
    }
    if (a.field.kind === 'input' && a.field.variable) {
      const prev = inputVars.get(a.field.variable);
      if (prev) issues.push({ severity: 'warn', code: 'text-field-shared-variable', message: `${where} and text "${prev}" are both input fields for "${a.field.variable}" (the last one typed wins)` });
      else inputVars.set(a.field.variable, a.id);
    }
  }
}

/** Camera modifiers (spec 2026-11-16-modifiers-everywhere): a loop needs two keys on that axis. */
function validateCameraModifiers(camera: Camera | undefined, issues: ValidationIssue[]): void {
  for (const [axis, m] of Object.entries(camera?.modifiers ?? {})) {
    if (!(['x', 'y', 'zoom', 'rotation'] as string[]).includes(axis) || !isPropertyModifier(m)) {
      issues.push({ severity: 'error', code: 'modifier-invalid', message: `camera has an invalid modifier on "${axis}"` });
      continue;
    }
    const track = camera!.tracks[axis as CameraAxis];
    if (m.loop && !(track && track.length >= 2 && track[track.length - 1].time > track[0].time)) {
      issues.push({ severity: 'warn', code: 'modifier-loop-no-keys', message: `camera loops "${axis}" but it has fewer than two keys (no effect)` });
    }
  }
}

/** Button symbols (spec 2026-11-19-button-symbols): `buttonStates` must name known states, and
 *  only does anything inside a button symbol. */
function validateButtonStates(objects: SceneObject[], inButton: boolean, where: string, issues: ValidationIssue[]): void {
  for (const o of objects) {
    if (o.buttonStates === undefined) continue;
    const bad = Array.isArray(o.buttonStates) ? o.buttonStates.filter((st) => !isButtonState(st)) : [o.buttonStates];
    if (bad.length > 0) {
      issues.push({ severity: 'error', code: 'button-state-unknown', message: `object "${o.id}" has unknown button state(s) ${JSON.stringify(bad)} (use up, over, down, hit)`, objectId: o.id });
    } else if (!inButton) {
      issues.push({ severity: 'warn', code: 'button-states-ignored', message: `object "${o.id}" in ${where} has button states but is not inside a button symbol (ignored)`, objectId: o.id });
    }
  }
}

/** Camera depth (roadmap 16, spec 2026-12-14-camera-depth): bad values are errors (dropped or
 *  clamped on load); depth inside a symbol, or with no camera to move, does nothing (warnings). */
function validateCameraDepth(objects: SceneObject[], view: { camera: boolean } | null, where: string, issues: ValidationIssue[]): void {
  for (const o of objects) {
    const hasDepth = o.depth !== undefined;
    const hasAttach = o.attachToCamera !== undefined;
    if (!hasDepth && !hasAttach) continue;
    if (hasDepth && (typeof o.depth !== 'number' || !Number.isFinite(o.depth) || o.depth < CAMERA_DEPTH_MIN || o.depth > CAMERA_DEPTH_MAX)) {
      issues.push({ severity: 'error', code: 'depth-invalid', message: `object "${o.id}" has depth ${JSON.stringify(o.depth)}; use a number from ${CAMERA_DEPTH_MIN} to ${CAMERA_DEPTH_MAX}`, objectId: o.id });
    }
    if (hasAttach && o.attachToCamera !== true) {
      issues.push({ severity: 'error', code: 'attach-invalid', message: `object "${o.id}" has attachToCamera ${JSON.stringify(o.attachToCamera)}; use true or leave it out`, objectId: o.id });
    }
    if (!view) {
      issues.push({ severity: 'warn', code: 'depth-in-symbol', message: `object "${o.id}" in ${where} has camera depth / attach to camera, which only works in the main timeline or a scene (ignored)`, objectId: o.id });
    } else if (!view.camera) {
      issues.push({ severity: 'warn', code: 'depth-no-camera', message: `object "${o.id}" has camera depth / attach to camera but ${where} has no camera, so it has no effect yet`, objectId: o.id });
    }
  }
}

/** Mask-layer links (spec 2026-11-13), per object list. Every case degrades to "rendered
 *  unmasked", so these are warnings; a link to a HIDDEN mask is a deliberate toggle, not an issue. */
function validateMasks(objects: SceneObject[], issues: ValidationIssue[]): void {
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  const warn = (o: SceneObject, code: string, message: string) => issues.push({ severity: 'warn', code, message, objectId: o.id });
  for (const o of objects) {
    // Blend modes (spec 2026-11-15-blend-modes): an unknown mode is dropped on load; inside mask
    // content a blend has nothing to blend with.
    if (o.blendMode !== undefined && !isBlendMode(o.blendMode)) {
      issues.push({ severity: 'error', code: 'blend-unknown', message: `object "${o.id}" has unknown blend mode ${JSON.stringify(o.blendMode)}`, objectId: o.id });
    } else if (o.blendMode && maskContentRoot(o, byId)) {
      warn(o, 'blend-in-mask', `object "${o.id}" is mask content; its blend mode "${o.blendMode}" has no effect`);
    }
    if (!o.isMask && (o.maskType !== undefined || o.maskInvert !== undefined)) {
      warn(o, 'mask-style-not-mask', `object "${o.id}" has a mask type / invert setting but is not a mask (ignored)`);
    }
    if (o.maskedBy === undefined) continue;
    const m = byId.get(o.maskedBy);
    if (!m) warn(o, 'mask-dangling', `object "${o.id}" is masked by missing object "${o.maskedBy}" (rendered unmasked)`);
    else if (m.isMask && isGuideInTree(m, byId)) warn(o, 'mask-is-guide', `object "${o.id}" is masked by guide "${m.id}" — a guide never masks (rendered unmasked)`);
    else if (!m.isMask) warn(o, 'mask-target-not-mask', `object "${o.id}" is masked by "${m.id}", which is not a mask (rendered unmasked)`);
    else if (!isRenderHidden(m, byId) && !resolveMaskTarget(o, byId)) {
      warn(o, 'mask-self', `object "${o.id}" is masked by itself, an ancestor, or a mask inside its own subtree (rendered unmasked)`);
    }
  }
}

/** Frame-by-frame layer invariants (spec 2026-11-07). Run on every scene AND every symbol's
 *  objects (frame layers inside symbols are the walk-cycle case). Errors are states the renderer
 *  can't interpret sensibly; warnings are states it degrades gracefully (always-exposed). */
function validateFrameLayers(objects: SceneObject[], issues: ValidationIssue[]): void {
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  for (const o of objects) {
    if (o.frames) {
      const err = (code: string, message: string) => issues.push({ severity: 'error', code, message, objectId: o.id });
      if (!o.isGroup) err('frames-on-non-group', `object "${o.id}" has frames but is not a group container`);
      const keys = o.frames.keys;
      if (keys.length === 0) {
        err('frame-keys-empty', `frame layer "${o.id}" has no keys`);
      } else {
        const ids = new Set<string>();
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (!Number.isFinite(k.time) || k.time < -KF_EPS) err('frame-key-negative-time', `frame layer "${o.id}" key "${k.id}" has invalid time ${k.time}`);
          if (ids.has(k.id)) err('frame-key-duplicate-id', `frame layer "${o.id}" has duplicate key id "${k.id}"`);
          ids.add(k.id);
          if (i > 0) {
            const d = k.time - keys[i - 1].time;
            if (Math.abs(d) <= KF_EPS) err('frame-key-duplicate-time', `frame layer "${o.id}" has two keys at ${k.time}s`);
            else if (d < 0) err('frame-keys-unsorted', `frame layer "${o.id}" keys are not sorted by time`);
          }
        }
        const last = Math.max(...keys.map((k) => k.time));
        if (!Number.isFinite(o.frames.end) || o.frames.end <= last + KF_EPS) {
          err('frame-end-before-last-key', `frame layer "${o.id}" end ${o.frames.end}s is not after its last key (${last}s)`);
        }
      }
    }
    const parent = o.parentId ? byId.get(o.parentId) : undefined;
    const parentLayer = parent?.isGroup && parent.frames ? parent : undefined;
    if (o.frameKeyId !== undefined) {
      if (!parentLayer) {
        issues.push({ severity: 'warn', code: 'frame-key-orphan', message: `object "${o.id}" has frameKeyId "${o.frameKeyId}" but its parent is not a frame layer (ignored)`, objectId: o.id });
      } else if (!parentLayer.frames!.keys.some((k) => k.id === o.frameKeyId)) {
        issues.push({ severity: 'warn', code: 'frame-key-dangling', message: `object "${o.id}" references missing key "${o.frameKeyId}" of frame layer "${parentLayer.id}" (always shown)`, objectId: o.id });
      }
    } else if (parentLayer) {
      issues.push({ severity: 'warn', code: 'frame-layer-child-unkeyed', message: `object "${o.id}" is a child of frame layer "${parentLayer.id}" but has no frameKeyId (always shown)`, objectId: o.id });
    }
  }
  // Live booleans may only combine operands drawn in the SAME frame key as the boolean itself
  // (then they appear/disappear together). Operands from another key, outside any key while the
  // boolean is inside one, or a whole frame layer as operand are unsupported in v1.
  const keyPath = (o: SceneObject): string => {
    const links: string[] = [];
    const seen = new Set<string>([o.id]);
    let node = o;
    while (node.parentId && !seen.has(node.parentId)) {
      const p = byId.get(node.parentId);
      if (!p?.isGroup) break;
      seen.add(p.id);
      if (p.frames && node.frameKeyId) links.push(`${p.id}:${node.frameKeyId}`);
      node = p;
    }
    return links.join('/');
  };
  for (const o of objects) {
    if (!o.boolean) continue;
    const own = keyPath(o);
    for (const id of o.boolean.operandIds) {
      const operand = byId.get(id);
      if (!operand) continue;
      if ((operand.isGroup && operand.frames) || keyPath(operand) !== own) {
        issues.push({ severity: 'error', code: 'boolean-frame-operand', message: `live boolean "${o.id}" uses operand "${id}" from a different frame key (or a whole frame layer) — not supported`, objectId: o.id });
      }
    }
  }
}

function validateScenes(scenes: Scene[], issues: ValidationIssue[]): void {
  if (scenes.length === 0) {
    issues.push({ severity: 'error', code: 'empty-scenes', message: 'project.scenes is present but empty' });
    return;
  }
  const seen = new Set<string>();
  scenes.forEach((s, i) => {
    if (s.duration <= 0) {
      issues.push({ severity: 'error', code: 'scene-nonpositive-duration', message: `scene "${s.id}" has non-positive duration ${s.duration}` });
    }
    if (seen.has(s.id)) {
      issues.push({ severity: 'error', code: 'duplicate-scene-id', message: `duplicate scene id "${s.id}"` });
    }
    seen.add(s.id);
    if (s.transitionIn && i === 0) {
      issues.push({ severity: 'warn', code: 'transition-on-first-scene', message: `scene "${s.id}" has a transitionIn but is first (ignored)` });
    }
    if (s.transitionIn && s.transitionIn.kind !== 'cut' && i > 0) {
      const d = s.transitionIn.duration;
      if (d > s.duration + KF_EPS || d > scenes[i - 1].duration + KF_EPS) {
        issues.push({ severity: 'warn', code: 'transition-too-long', message: `scene "${s.id}" transition (${d}s) exceeds an adjacent scene's duration` });
      }
    }
  });
}

/** Project-level (master-timeline) audio checks — audio is NOT scene-scoped (`Project.audioClips`/
 *  `audioTracks` are a single global mixer regardless of `scenes`), so this runs once against the
 *  whole project rather than per-scene. Builders are pure (no clamping), so this is the ONLY place
 *  an out-of-range gain/pan/frequency or a bad clip window surfaces to an agent. */
function validateAudio(project: Project, issues: ValidationIssue[]): void {
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  const tracks = project.audioTracks ?? [];
  const trackIds = new Set(tracks.map((t) => t.id));

  // Sounds inside symbols (roadmap 19) are checked like timeline clips.
  const symbolClips = project.assets.flatMap((a) => (a.kind === 'symbol' ? a.audioClips ?? [] : []));
  for (const c of [...project.audioClips, ...symbolClips]) {
    if (c.sync !== undefined && !['event', 'start', 'stop', 'stream'].includes(c.sync)) {
      issues.push({ severity: 'error', code: 'audio-sync', message: `audio clip "${c.id}" sync "${c.sync}" is not event, start, stop or stream`, objectId: c.id });
    }
    if (c.repeat !== undefined && !(Number.isInteger(c.repeat) && c.repeat >= 2 && c.repeat <= 1000)) {
      issues.push({ severity: 'error', code: 'audio-repeat', message: `audio clip "${c.id}" repeat ${c.repeat} is not a whole number from 2 to 1000`, objectId: c.id });
    }
    if (c.sync === 'stop' && !project.audioClips.concat(symbolClips).some((o) => o.id !== c.id && o.assetId === c.assetId && o.sync !== 'stop')) {
      issues.push({ severity: 'warn', code: 'audio-stop-unmatched', message: `audio clip "${c.id}" stops "${c.assetId}", which no other clip plays`, objectId: c.id });
    }
    const asset = assets.get(c.assetId);
    if (!asset || asset.kind !== 'audio') {
      issues.push({ severity: 'error', code: 'dangling-audio-asset', message: `audio clip "${c.id}" references a missing or non-audio asset "${c.assetId}"`, objectId: c.id });
    }
    if (c.trackId && !trackIds.has(c.trackId)) {
      issues.push({ severity: 'warn', code: 'dangling-audio-track', message: `audio clip "${c.id}" references missing track "${c.trackId}" — plays on the default lane`, objectId: c.id });
    }
    const maxOut = asset?.kind === 'audio' ? asset.duration : undefined;
    if (c.inPoint < 0 || c.outPoint < 0 || c.inPoint >= c.outPoint || (maxOut !== undefined && c.outPoint > maxOut)) {
      issues.push({ severity: 'error', code: 'audio-clip-window', message: `audio clip "${c.id}" has an invalid in/out window (in=${c.inPoint}, out=${c.outPoint}${maxOut !== undefined ? `, asset duration=${maxOut}` : ''})`, objectId: c.id });
    }
    const len = c.outPoint - c.inPoint;
    for (const key of ['fadeIn', 'fadeOut'] as const) {
      const v = c[key];
      if (v !== undefined && len > 0 && v > len) {
        issues.push({ severity: 'warn', code: 'audio-fade-too-long', message: `audio clip "${c.id}" ${key} ${v}s exceeds its clip length ${len}s (clamps at runtime)`, objectId: c.id });
      }
    }
    if (c.volume < 0 || c.volume > 1) {
      issues.push({ severity: 'error', code: 'audio-volume-range', message: `audio clip "${c.id}" volume ${c.volume} is not in [0, 1]`, objectId: c.id });
    }
  }

  // Captions (roadmap 19): cues past the end of the movie never show.
  const movieEnd = computeProjectDuration(project);
  for (const t of project.captions ?? []) {
    const late = t.cues.filter((c) => c.start >= movieEnd);
    if (late.length && movieEnd > 0) issues.push({ severity: 'warn', code: 'caption-after-end', message: `caption track "${t.label}" has ${late.length} cue(s) starting after the movie ends (${Math.round(movieEnd * 100) / 100}s); they never show` });
  }

  // Accessible published HTML (roadmap 19): a button with no name is announced by a fallback.
  for (const o of unnamedButtons(project)) {
    issues.push({ severity: 'warn', code: 'unnamed-button', message: `"${o.id}" can be clicked in the player but has no accessible name; screen readers will call it "${o.name || 'Button'}" (set_accessibility name)`, objectId: o.id });
  }

  for (const a of project.assets) {
    if (a.kind === 'vector' && a.style.strokeScale !== undefined && !STROKE_SCALE_MODES.includes(a.style.strokeScale)) {
      issues.push({ severity: 'warn', code: 'stroke-scale', message: `shape asset "${a.id}" has an unknown strokeScale "${String(a.style.strokeScale)}" (use none, horizontal, vertical or hairline); it scales normally`, objectId: a.id });
    }
    if (a.kind === 'vector' && a.style.strokeBrush) {
      const src = assets.get(a.style.strokeBrush.assetId);
      if (!src || (src.kind !== 'symbol' && src.kind !== 'vector') || src.id === a.id) {
        issues.push({ severity: 'warn', code: 'stroke-brush-missing', message: `shape asset "${a.id}" has a brush "${a.style.strokeBrush.assetId}", which is ${src ? 'not a usable symbol' : 'not in the library'}; it draws the plain stroke`, objectId: a.id });
      } else if (a.shapeType !== 'path') {
        issues.push({ severity: 'warn', code: 'stroke-brush-missing', message: `shape asset "${a.id}" is a ${a.shapeType}; only paths draw a brush (set_stroke_brush converts it)`, objectId: a.id });
      }
    }
    if (a.kind !== 'symbol') continue;
    for (const [state, id] of Object.entries(a.buttonSounds ?? {})) {
      if (assets.get(id ?? '')?.kind !== 'audio') {
        issues.push({ severity: 'error', code: 'dangling-button-sound', message: `symbol "${a.id}" ${state} sound references a missing or non-audio asset "${id}"`, objectId: a.id });
      }
    }
  }

  for (const t of tracks) {
    if (t.gain < 0 || t.gain > 1) {
      issues.push({ severity: 'error', code: 'audio-gain-range', message: `audio track "${t.id}" gain ${t.gain} is not in [0, 1]`, objectId: t.id });
    }
    if (t.pan !== undefined && (t.pan < -1 || t.pan > 1)) {
      issues.push({ severity: 'error', code: 'audio-pan-range', message: `audio track "${t.id}" pan ${t.pan} is not in [-1, 1]`, objectId: t.id });
    }
    if (t.filter && (t.filter.frequency < 10 || t.filter.frequency > 24000)) {
      issues.push({ severity: 'error', code: 'audio-filter-frequency-range', message: `audio track "${t.id}" filter frequency ${t.filter.frequency}Hz is not in [10, 24000]`, objectId: t.id });
    }
  }
}

// --- M9 interactivity/scripting validation (spec §8) --------------------------------------------

const POINTER_EVENTS = new Set(['click', 'pointerdown', 'pointerup', 'hoverEnter', 'hoverLeave', 'drop']);
const GLOBAL_EVENTS = new Set(['keydown', 'keyup', 'sceneStart', 'sceneEnd', 'tick', 'timer']);
/** Object actions require a target (the behavior's own object when on an object, an explicit
 *  `args.targetId` when on a project handler) — see the `Behavior`/`BehaviorAction` model doc. */
const OBJECT_ACTION_KINDS = new Set(['show', 'hide', 'setOpacity', 'setPosition', 'setText', 'clipPlay', 'clipStop', 'clipGoto', 'clipStep', 'startDrag', 'setRotation', 'setScale', 'setFill']);
/** Movie-clip actions (roadmap 20): their target must be a symbol instance. */
const CLIP_ACTION_KINDS = new Set(['clipPlay', 'clipStop', 'clipGoto', 'clipStep']);
/** Which of an action kind's `args` entries are SavigScript source (vs. a literal id/name) —
 *  mirrors the `BehaviorAction.args` doc comment exactly. */
const EXPR_ARG_KEYS: Partial<Record<BehaviorAction['kind'], string[]>> = {
  seek: ['time'],
  setVar: ['value'],
  setOpacity: ['value'],
  setPosition: ['dx', 'dy'],
  setText: ['value'],
  playSound: ['volume'],
  clipGoto: ['frame'],
  clipStep: ['by'],
  startTimer: ['seconds'],
  setRotation: ['value'],
  setScale: ['x', 'y'],
  setFill: ['value'],
};
/** Read-only built-ins (spec §4) — plain identifiers, not flagged as undeclared. */
const BUILTIN_NAMES = new Set(['time', 'sceneIndex', 'sceneTime', 'mouseX', 'mouseY']);

function collectVarNames(expr: Expr, out: Set<string>): void {
  switch (expr.kind) {
    case 'var':
      out.add(expr.name);
      break;
    case 'unary':
      collectVarNames(expr.expr, out);
      break;
    case 'binary':
      collectVarNames(expr.left, out);
      collectVarNames(expr.right, out);
      break;
    case 'ternary':
      collectVarNames(expr.cond, out);
      collectVarNames(expr.then, out);
      collectVarNames(expr.else, out);
      break;
    default:
      break; // 'lit' / 'call' have no variable references
  }
}

/** Collect the object ids referenced by xOf('id')/yOf('id')/frameOf('id') calls. */
function collectObjectRefs(expr: Expr, out: Set<string>): void {
  switch (expr.kind) {
    case 'call':
      if (expr.arg !== undefined) out.add(expr.arg);
      if (expr.arg2 !== undefined) out.add(expr.arg2);
      break;
    case 'unary':
      collectObjectRefs(expr.expr, out);
      break;
    case 'binary':
      collectObjectRefs(expr.left, out);
      collectObjectRefs(expr.right, out);
      break;
    case 'ternary':
      collectObjectRefs(expr.cond, out);
      collectObjectRefs(expr.then, out);
      collectObjectRefs(expr.else, out);
      break;
    default:
      break;
  }
}

/** Parse `src` (a guard or an expression arg): a parse failure is a `script-parse-error` (message
 *  embeds the parser's `pos`); on success, any referenced identifier that is neither a built-in
 *  nor a declared variable is an `undeclared-variable` warning. */
function checkExpr(src: string, label: string, declared: Set<string>, knownObjects: ReadonlyMap<string, unknown>, issues: ValidationIssue[], objectId?: string): void {
  const result = parse(src);
  if (!result.ok) {
    issues.push({ severity: 'error', code: 'script-parse-error', message: `${label}: ${result.message} at position ${result.pos}`, ...(objectId ? { objectId } : {}) });
    return;
  }
  const names = new Set<string>();
  collectVarNames(result.ast, names);
  for (const name of names) {
    if (!BUILTIN_NAMES.has(name) && !declared.has(name)) {
      issues.push({ severity: 'warn', code: 'undeclared-variable', message: `${label}: undeclared variable "${name}"`, ...(objectId ? { objectId } : {}) });
    }
  }
  const refs = new Set<string>();
  collectObjectRefs(result.ast, refs);
  for (const ref of refs) {
    if (!knownObjects.has(ref)) {
      issues.push({ severity: 'warn', code: 'script-object-ref', message: `${label}: xOf/yOf references missing object "${ref}"`, ...(objectId ? { objectId } : {}) });
    }
  }
}

function isTextObject(project: Project, obj: SceneObject): boolean {
  if (obj.isGroup) return false;
  const asset = project.assets.find((a) => a.id === obj.assetId);
  return asset?.kind === 'text';
}

/** Validate one `Behavior` — either on an object (`context: 'object'`, `objectId` = its owner,
 *  always a valid implicit action target) or a project-level global handler (`context: 'global'`,
 *  `objectId` undefined, so an object action MUST name an explicit `args.targetId`). */
function validateBehavior(
  project: Project,
  behavior: Behavior,
  context: 'object' | 'global',
  label: string,
  declaredVars: Set<string>,
  knownSceneIds: Set<string>,
  objectsById: Map<string, SceneObject>,
  issues: ValidationIssue[],
  objectId?: string,
): void {
  const isPointer = POINTER_EVENTS.has(behavior.event);
  const isGlobal = GLOBAL_EVENTS.has(behavior.event);
  if (context === 'object' && isGlobal) {
    issues.push({ severity: 'error', code: 'behavior-event-placement', message: `${label}: global event "${behavior.event}" is not valid on an object (belongs on a project handler)`, ...(objectId ? { objectId } : {}) });
  }
  if (context === 'global' && isPointer) {
    issues.push({ severity: 'error', code: 'behavior-event-placement', message: `${label}: pointer event "${behavior.event}" is not valid on a project handler (belongs on an object)`, ...(objectId ? { objectId } : {}) });
  }
  if ((behavior.event === 'keydown' || behavior.event === 'keyup' || behavior.event === 'timer') && !behavior.key) {
    issues.push({ severity: 'error', code: 'behavior-key-missing', message: `${label}: "${behavior.event}" requires a ${behavior.event === 'timer' ? 'timer name in key' : 'key'}`, ...(objectId ? { objectId } : {}) });
  }
  if (behavior.sceneId !== undefined && !knownSceneIds.has(behavior.sceneId)) {
    issues.push({ severity: 'error', code: 'dangling-behavior-scene', message: `${label}: references missing scene "${behavior.sceneId}"`, ...(objectId ? { objectId } : {}) });
  }

  behavior.actions.forEach((action, i) => {
    const actionLabel = `${label} action[${i}] (${action.kind})`;
    if (action.if !== undefined) checkExpr(action.if, `${actionLabel} if`, declaredVars, objectsById, issues, objectId);
    for (const key of EXPR_ARG_KEYS[action.kind] ?? []) {
      const src = action.args?.[key];
      if (src !== undefined) checkExpr(src, `${actionLabel} args.${key}`, declaredVars, objectsById, issues, objectId);
    }
    if (action.kind === 'gotoScene') {
      const sceneId = action.args?.sceneId;
      if (sceneId !== undefined && !knownSceneIds.has(sceneId)) {
        issues.push({ severity: 'error', code: 'dangling-behavior-scene', message: `${actionLabel}: references missing scene "${sceneId}"`, ...(objectId ? { objectId } : {}) });
      }
    }
    if ((action.kind === 'startTimer' || action.kind === 'stopTimer') && !action.args?.name) {
      issues.push({ severity: 'error', code: 'timer-name-missing', message: `${actionLabel}: requires args.name`, ...(objectId ? { objectId } : {}) });
    }
    if (action.kind === 'startTimer' && action.args?.seconds === undefined) {
      issues.push({ severity: 'error', code: 'timer-seconds-missing', message: `${actionLabel}: requires args.seconds`, ...(objectId ? { objectId } : {}) });
    }
    if (action.kind === 'openUrl' && !isSafeScriptUrl(action.args?.url ?? '')) {
      issues.push({ severity: 'error', code: 'unsafe-url', message: `${actionLabel}: args.url must be an http(s) or mailto link`, ...(objectId ? { objectId } : {}) });
    }
    if (action.kind === 'playSound' || action.kind === 'stopSound') {
      const assetId = action.args?.assetId;
      const asset = assetId === undefined ? undefined : project.assets.find((a) => a.id === assetId);
      if (assetId === undefined) {
        issues.push({ severity: 'error', code: 'behavior-sound-missing', message: `${actionLabel}: requires args.assetId (an audio asset)`, ...(objectId ? { objectId } : {}) });
      } else if (asset?.kind !== 'audio') {
        issues.push({ severity: 'error', code: 'dangling-behavior-sound', message: `${actionLabel}: references missing audio asset "${assetId}"`, ...(objectId ? { objectId } : {}) });
      }
    }
    if (OBJECT_ACTION_KINDS.has(action.kind)) {
      const explicitTarget = action.args?.targetId;
      const effectiveTarget = explicitTarget ?? (context === 'object' ? objectId : undefined);
      if (effectiveTarget === undefined) {
        issues.push({ severity: 'error', code: 'behavior-target-missing', message: `${actionLabel}: object action on a project handler requires args.targetId` });
        return;
      }
      const target = objectsById.get(effectiveTarget);
      if (!target) {
        issues.push({ severity: 'error', code: 'dangling-behavior-target', message: `${actionLabel}: references missing object "${effectiveTarget}"`, ...(objectId ? { objectId } : {}) });
      } else if (action.kind === 'setText' && !isTextObject(project, target)) {
        issues.push({ severity: 'error', code: 'settext-target-not-text', message: `${actionLabel}: setText target "${effectiveTarget}" is not a text object`, ...(objectId ? { objectId } : {}) });
      } else if (CLIP_ACTION_KINDS.has(action.kind)) {
        const asset = project.assets.find((a) => a.id === target.assetId);
        if (asset?.kind !== 'symbol') {
          issues.push({ severity: 'error', code: 'clip-target-not-symbol', message: `${actionLabel}: target "${effectiveTarget}" is not a symbol instance`, ...(objectId ? { objectId } : {}) });
        } else if (action.kind === 'clipGoto') {
          const label = action.args?.label;
          if (label) {
            if (clipLabelTime(asset, label) === undefined) {
              issues.push({ severity: 'error', code: 'clip-label-missing', message: `${actionLabel}: symbol "${asset.name}" has no frame label "${label}"`, ...(objectId ? { objectId } : {}) });
            }
          } else if (action.args?.frame === undefined) {
            issues.push({ severity: 'error', code: 'clip-goto-missing', message: `${actionLabel}: needs args.frame or args.label`, ...(objectId ? { objectId } : {}) });
          }
        }
      }
    }
  });
}

/** Project-level (regardless of scenes) interactivity checks: declared-variable duplicates, then
 *  every object behavior (across root AND every scene) and every global handler. */
function validateInteractions(project: Project, issues: ValidationIssue[]): void {
  const model = project.interactions;
  const objectsById = new Map<string, SceneObject>();
  for (const scene of projectScenes(project)) {
    for (const o of scene.objects) objectsById.set(o.id, o);
  }
  const knownSceneIds = new Set(projectScenes(project).map((s) => s.id));

  const variables = model?.variables ?? [];
  const declaredVars = new Set(variables.map((v) => v.name));
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const v of variables) {
    if (seen.has(v.name)) dup.add(v.name);
    seen.add(v.name);
  }
  for (const name of dup) {
    issues.push({ severity: 'error', code: 'duplicate-variable', message: `variable "${name}" is declared more than once` });
  }

  for (const scene of projectScenes(project)) {
    for (const o of scene.objects) {
      for (const b of o.behaviors ?? []) {
        validateBehavior(project, b, 'object', `object "${o.id}" behavior "${b.id}"`, declaredVars, knownSceneIds, objectsById, issues, o.id);
      }
    }
  }
  for (const b of model?.handlers ?? []) {
    validateBehavior(project, b, 'global', `handler "${b.id}"`, declaredVars, knownSceneIds, objectsById, issues);
  }
}

function validateDrivers(project: Project, issues: ValidationIssue[]): void {
  const lists: SceneObject[][] = [project.objects, ...(project.scenes ?? []).map((s) => s.objects), ...project.assets.flatMap((a) => (a.kind === 'symbol' ? [a.objects] : []))];
  for (const objs of lists) {
    for (const o of objs) {
      for (const [prop, d] of Object.entries(o.drivers ?? {})) {
        if (!d || d.source.kind !== 'data') continue;
        const src = d.source;
        const t = project.assets.find((a): a is DataAsset => a.id === src.assetId && a.kind === 'data');
        const missing = !t ? `missing data table "${src.assetId}"` : !t.columns.includes(src.column) ? `missing column "${src.column}" of "${t.name}"` : src.timeColumn !== undefined && !t.columns.includes(src.timeColumn) ? `missing time column "${src.timeColumn}" of "${t.name}"` : null;
        if (missing) issues.push({ severity: 'warn', code: 'driver-missing-source', message: `${prop} of "${o.id}" is driven by a ${missing}; it keeps its last values`, objectId: o.id });
      }
    }
  }
}

export function validateProject(project: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const assetIds = new Set(project.assets.map((a) => a.id));
  const { width, height } = project.meta;

  // Bitmap images (spec 2026-11-15-bitmap-import): only inline base64 PNG/JPEG/GIF/WebP draws.
  for (const a of project.assets) {
    if (a.kind === 'image' && !isSafeImageDataUrl(a.dataUrl)) {
      issues.push({ severity: 'error', code: 'image-bad-src', message: `image asset "${a.id}" has no valid base64 PNG/JPEG/GIF/WebP data URL (draws as an empty box)` });
    }
  }

  // Source-of-truth invariant (§3): scenes present ⇒ root objects must be empty.
  if (project.scenes && project.objects.length > 0) {
    issues.push({ severity: 'error', code: 'scenes-objects-conflict', message: 'project.scenes is present but project.objects is non-empty (source-of-truth violation)' });
  }

  // Timeline markers (roadmap 15 slice 7): a marker past its scene's end never comes up.
  const markerSets: Array<{ where: string; markers: TimeMarker[] | undefined; duration: number }> = project.scenes
    ? project.scenes.map((sc) => ({ where: `scene "${sc.name}"`, markers: sc.markers, duration: sc.duration }))
    : [{ where: 'the timeline', markers: project.markers, duration: computeProjectDuration(project) }];
  for (const { where, markers, duration } of markerSets) {
    for (const m of markers ?? []) {
      if (m.time > duration + 1e-9) {
        issues.push({ severity: 'warn', code: 'marker-out-of-range', message: `marker "${m.label}" at ${m.time}s is past the end of ${where} (${duration}s)` });
      }
    }
  }

  for (const scene of projectScenes(project)) {
    validateButtonStates(scene.objects, false, 'the stage', issues);
    const ctx: SceneCtx = { assetIds, width, height, duration: scene.duration };
    validateSceneObjects(scene.objects, ctx, issues);
    validateFrameLayers(scene.objects, issues);
    validateMasks(scene.objects, issues);
    validateCameraDepth(scene.objects, { camera: !!scene.camera }, project.scenes ? `scene "${scene.name}"` : 'the stage', issues);
    validateModifiers(scene.objects, issues);
    validateFilters(scene.objects, issues);
    validateCameraModifiers(scene.camera, issues);
    validateTextAnimators(project, scene.objects, issues);
  }
  for (const a of project.assets) {
    if (a.kind === 'symbol') {
      validateObjectIdentity(a.objects, issues, ` in symbol "${a.id}"`);
      validateButtonStates(a.objects, a.button === true, `symbol "${a.id}"`, issues);
      validateFrameLayers(a.objects, issues);
      validateMasks(a.objects, issues);
      validateCameraDepth(a.objects, null, `symbol "${a.id}"`, issues);
      validateModifiers(a.objects, issues);
      validateFilters(a.objects, issues);
    }
  }

  // Symbol cycles (project-global, unchanged).
  for (const a of project.assets) {
    if (a.kind === 'symbol' && symbolContains(a.id, a.id, project.assets)) {
      issues.push({ severity: 'error', code: 'symbol-cycle', message: `symbol "${a.id}" (${a.name}) transitively contains itself` });
    }
  }

  // Scene-level checks (only when truly multi-scene).
  if (project.scenes) validateScenes(project.scenes, issues);

  // Audio is project-level (the master timeline), not scene-scoped — validate it once regardless
  // of scenes.
  validateAudio(project, issues);

  // Drivers (roadmap 16): a driver whose table or column is gone keeps its last bake.
  validateDrivers(project, issues);

  // Rich text + fields (roadmap 17) are asset-level.
  validateRichTexts(project, issues);

  // Interactions (M9) are project-wide too (object behaviors can target ANY scene) — validate
  // once regardless of scenes.
  validateInteractions(project, issues);

  return issues;
}
