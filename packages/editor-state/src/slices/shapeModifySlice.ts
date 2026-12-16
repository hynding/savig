// Modify › Shape (roadmap 19, spec 2026-12-16-modify-shape-design): Smooth, Straighten, Optimize
// Curves and Expand Fill on every selected path, as one undo step. The geometry and its gates
// live in the engine's shapeModify.ts, shared with the agent builders.
import { applyInkBottle, computeShapeModifyEffect, isLockedInTree, shapeModifyBlocker, snapToFrame, softenFillEdges, type ShapeModifyOp, type VectorAsset } from '@savig/engine';
import { replaceObjectInScene, withSceneObjects, type SliceCreator } from '../store-internals';
import { selectActiveObjects, selectActiveScope } from '../selectors';

const OP_NAMES: Record<ShapeModifyOp['kind'], string> = { smooth: 'smooth', straighten: 'straighten', optimize: 'optimize', expand: 'expand' };

export const createShapeModifySlice: SliceCreator<'modifyShape' | 'softenFillEdges' | 'inkBottleAt'> = (set, get) => ({
  modifyShape(op) {
    const s = get();
    const objects = selectActiveObjects(s);
    const byId = new Map(objects.map((o) => [o.id, o]));
    let project = s.history.present;
    const scope = selectActiveScope(s);
    let changed = 0;
    let skipped: string | null = null;
    for (const id of s.selectedObjectIds) {
      const obj = byId.get(id);
      if (!obj || obj.isGroup) continue;
      if (isLockedInTree(obj, byId)) {
        skipped ??= 'it is locked';
        continue;
      }
      const asset = project.assets.find((a) => a.id === obj.assetId);
      if (asset?.kind !== 'vector') continue;
      const blocker = shapeModifyBlocker(obj, asset, op, objects);
      if (blocker) {
        skipped ??= `it is ${blocker}`;
        continue;
      }
      const effect = computeShapeModifyEffect(obj, asset as VectorAsset, op, s.time);
      if (!effect) continue;
      project = { ...project, assets: project.assets.map((a) => (a.id === asset.id ? effect.nextAsset : a)) };
      project = replaceObjectInScene(project, scope, effect.nextObj);
      changed++;
    }
    if (changed > 0) {
      get().commit(project);
      set({ selectedNodeIndex: null });
    } else if (skipped) {
      get().pushToast('error', `Can't ${OP_NAMES[op.kind]} this shape: ${skipped}.`);
    } else if (op.kind === 'expand' && op.distance < 0) {
      get().pushToast('info', 'Nothing left to inset: the shape is thinner than that.');
    } else {
      get().pushToast('info', 'Select a shape drawn with paths to change it.');
    }
    return changed;
  },

  softenFillEdges(opts) {
    const s = get();
    const scope = selectActiveScope(s);
    const project0 = s.history.present;
    let objects = selectActiveObjects(s);
    let assets = project0.assets;
    const added: string[] = [];
    let softened = 0;
    let skipped: string | null = null;
    for (const id of s.selectedObjectIds) {
      const byId = new Map(objects.map((o) => [o.id, o]));
      const obj = byId.get(id);
      if (!obj || obj.isGroup) continue;
      if (isLockedInTree(obj, byId)) {
        skipped ??= 'it is locked';
        continue;
      }
      const asset = assets.find((a) => a.id === obj.assetId);
      if (asset?.kind !== 'vector') continue;
      const blocker = shapeModifyBlocker(obj, asset, { kind: 'expand', distance: 1 }, objects);
      if (blocker) {
        skipped ??= `it is ${blocker}`;
        continue;
      }
      const r = softenFillEdges({ ...project0, objects, assets }, id, opts, s.time);
      if (!r) continue;
      objects = r.objects;
      assets = r.assets;
      added.push(...r.bandIds);
      softened++;
    }
    if (softened === 0) {
      get().pushToast(skipped ? 'error' : 'info', skipped ? `Can't soften this shape: ${skipped}.` : 'Select a closed shape drawn with paths to soften its edges.');
      return 0;
    }
    // Assets first, then the scope's objects: inside a symbol the objects live in its asset.
    get().commit(withSceneObjects({ ...project0, assets }, scope, objects));
    const ids = [...s.selectedObjectIds, ...added];
    set({ selectedObjectIds: ids, selectedObjectId: s.selectedObjectId, selectedNodeIndex: null });
    return softened;
  },

  inkBottleAt(objectId) {
    const s = get();
    const project = s.history.present;
    const time = snapToFrame(s.time, project.meta.fps);
    const view = { ...project, objects: selectActiveObjects(s) };
    const r = applyInkBottle(view, objectId, { color: s.inkColor, width: s.inkWidth, time, ...(s.autoKey ? { keyAt: time } : {}) });
    if ('refused' in r) {
      if (r.refused === 'locked') s.pushToast('error', 'That shape is locked.');
      else s.pushToast('info', 'The Ink Bottle strokes shapes and text: click a drawing (open a symbol to stroke what is inside).');
      return;
    }
    get().commit(withSceneObjects({ ...project, assets: r.assets }, selectActiveScope(s), r.objects));
  },
});
