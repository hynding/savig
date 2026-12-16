// Modify › Shape and the Ink Bottle for agents (roadmap 19, spec 2026-12-16-modify-shape-design).
// Pure builders over the engine's shared effects, so a script gets exactly what the editor's
// commands do. Operate on `project.objects` (route through `withScene` for other scenes).
import { applyInkBottle, computeShapeModifyEffect, shapeModifyBlocker, softenFillEdges as softenEngine } from '@savig/engine';
import type { Project, SceneObject, ShapeModifyOp, SoftenOptions, VectorAsset } from '@savig/engine';

function requireObject(project: Project, id: string): SceneObject {
  const o = project.objects.find((x) => x.id === id);
  if (!o) throw new Error(`savig/core: no object "${id}"`);
  return o;
}

/** Apply one Modify › Shape operation to a path object. Throws when the object can't take it
 *  (not a path, morphing, boolean, skinned, pin-warped, or an open path for expand). Returns the
 *  project unchanged when nothing would change (e.g. an inset that removes the whole shape). */
export function modifyShape(project: Project, objectId: string, op: ShapeModifyOp, time = 0): Project {
  const obj = requireObject(project, objectId);
  const asset = project.assets.find((a) => a.id === obj.assetId);
  const why = shapeModifyBlocker(obj, asset?.kind === 'vector' ? asset : undefined, op, project.objects);
  if (why) throw new Error(`savig/core: can't ${op.kind} "${objectId}": it is ${why}`);
  const effect = computeShapeModifyEffect(obj, asset as VectorAsset, op, time);
  if (!effect) return project;
  return {
    ...project,
    assets: project.assets.map((a) => (a.id === effect.nextAsset.id ? effect.nextAsset : a)),
    objects: project.objects.map((o) => (o.id === objectId ? effect.nextObj : o)),
  };
}

/** Smooth (strength 1 = one pass of the editor command). */
export const smoothShape = (project: Project, objectId: string, strength = 1): Project => modifyShape(project, objectId, { kind: 'smooth', strength });
/** Straighten; `recognizeShapes` (default true) snaps near-ovals, triangles and rectangles. */
export const straightenShape = (project: Project, objectId: string, strength = 1, recognizeShapes = true): Project =>
  modifyShape(project, objectId, { kind: 'straighten', strength, recognizeShapes });
/** Optimize Curves, amount 0..100 (default 50). */
export const optimizeShape = (project: Project, objectId: string, amount?: number): Project => modifyShape(project, objectId, { kind: 'optimize', ...(amount !== undefined ? { amount } : {}) });
/** Expand Fill (distance > 0) or inset (< 0), in Stage pixels. */
export const expandFill = (project: Project, objectId: string, distance: number): Project => modifyShape(project, objectId, { kind: 'expand', distance });

/** Soften Fill Edges: adds banded soft-edge objects above the shape. Returns their ids. */
export function softenFillEdges(project: Project, objectId: string, opts: SoftenOptions, time = 0): { project: Project; bandIds: string[] } {
  const obj = requireObject(project, objectId);
  const asset = project.assets.find((a) => a.id === obj.assetId);
  const why = shapeModifyBlocker(obj, asset?.kind === 'vector' ? asset : undefined, { kind: 'expand', distance: 1 }, project.objects);
  if (why) throw new Error(`savig/core: can't soften "${objectId}": it is ${why}`);
  const r = softenEngine(project, objectId, opts, time);
  if (!r) return { project, bandIds: [] };
  return { project: { ...project, objects: r.objects, assets: r.assets }, bandIds: r.bandIds };
}

/** Ink Bottle: give a shape or text this stroke colour and width. `keyAt` writes the colour as a
 *  keyframe at that time instead. Locks are an editor concept and are ignored here. */
export function applyStroke(project: Project, objectId: string, opts: { color: string; width: number; keyAt?: number }): Project {
  requireObject(project, objectId);
  const unlocked = { ...project, objects: project.objects.map((o) => (o.locked ? { ...o, locked: false } : o)) };
  const r = applyInkBottle(unlocked, objectId, opts);
  if ('refused' in r) throw new Error(`savig/core: applyStroke target is not a shape or text ("${objectId}")`);
  const locked = new Set(project.objects.filter((o) => o.locked).map((o) => o.id));
  return { ...project, assets: r.assets, objects: r.objects.map((o) => (locked.has(o.id) ? { ...o, locked: true } : o)) };
}
