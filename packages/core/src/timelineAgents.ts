/** Roadmap 18 timeline builders for agents: convert a tween to frame-by-frame, and saved eases
 *  (presets by name). Same contract as build.ts: pure, id-addressed, root-scene only (MCP wraps
 *  them in `withScene`), fail loud on bad references. */
import {
  BUILTIN_EASES,
  computeProjectDuration,
  convertTweenToFrames,
  deleteEase as deleteEaseOp,
  easeByName,
  isCubicBezierEasing,
  newId,
  objectsMaxKeyframeTime,
  saveEase as saveEaseOp,
} from '@savig/engine';
import type { CubicBezierEasing, Easing, Project } from '@savig/engine';

/** Replace an animated object with a frame-by-frame layer of static drawings, one every `every`
 *  frames (1 = every frame, 2 = on twos). Returns the new layer's id and key count. */
export function convertToFrames(
  project: Project,
  objectId: string,
  opts: { every?: number; ids?: () => string } = {},
): { project: Project; layerId: string; keyCount: number } {
  if (!project.objects.some((o) => o.id === objectId)) throw new Error(`savig/core: no object with id "${objectId}"`);
  const duration = Math.max(computeProjectDuration(project), objectsMaxKeyframeTime(project.objects));
  const res = convertTweenToFrames(project.objects, project.assets, objectId, {
    fps: project.meta.fps,
    every: opts.every,
    duration,
    newId: opts.ids ?? newId,
  });
  if (!res.ok) throw new Error(`savig/core: can't convert "${objectId}": ${res.reason}`);
  return { project: { ...project, objects: res.objects, assets: res.assets }, layerId: res.layerId, keyCount: res.keyCount };
}

/** An easing from an agent's input: a curve object, one of the four basic names, a saved ease's
 *  name or a built-in preset name ("backOut", "Cubic In Out"). Undefined stays undefined. */
export function resolveEasing(project: Project, v: unknown): Easing | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') {
    const hit = easeByName(v, project.eases ?? []);
    if (hit) return hit;
    throw new Error(`savig/core: unknown easing "${v}" — use linear, easeIn, easeOut, easeInOut, a saved ease (${(project.eases ?? []).map((e) => e.name).join(', ') || 'none'}) or a preset (${BUILTIN_EASES.map((e) => e.name).join(', ')})`);
  }
  if (isCubicBezierEasing(v)) return { type: 'cubicBezier', p1: v.p1, p2: v.p2, p3: v.p3, p4: v.p4 };
  throw new Error('savig/core: an easing is a name or { type: "cubicBezier", p1, p2, p3, p4 } (x in 0..1, y in -0.5..1.5)');
}

/** Save a curve (or a preset, by name) as a named ease in the document; the same name replaces. */
export function saveEase(project: Project, name: string, easing: CubicBezierEasing | string, opts: { id?: string } = {}): Project {
  const curve = resolveEasing(project, easing);
  if (!curve || typeof curve === 'string') throw new Error('savig/core: only a cubic-bezier curve can be saved as an ease');
  return saveEaseOp(project, name, curve, opts.id ?? newId());
}

/** Remove a saved ease by id or name (any case). */
export function deleteEase(project: Project, idOrName: string): Project {
  const hit = project.eases?.find((e) => e.id === idOrName || e.name.toLowerCase() === idOrName.toLowerCase());
  if (!hit) throw new Error(`savig/core: no saved ease "${idOrName}"`);
  return deleteEaseOp(project, hit.id);
}

/** The document's saved eases and the built-in presets, as plain rows. */
export function listEases(project: Project): { saved: Array<{ id: string; name: string; easing: CubicBezierEasing }>; presets: string[] } {
  return { saved: (project.eases ?? []).map((e) => ({ id: e.id, name: e.name, easing: { ...e.easing } })), presets: BUILTIN_EASES.map((e) => e.name) };
}
