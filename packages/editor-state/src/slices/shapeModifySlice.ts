// Modify › Shape (roadmap 19, spec 2026-12-16-modify-shape-design): Smooth, Straighten, Optimize
// Curves and Expand Fill on every selected path, as one undo step. The geometry and its gates
// live in the engine's shapeModify.ts, shared with the agent builders.
import { computeShapeModifyEffect, isLockedInTree, shapeModifyBlocker, type ShapeModifyOp, type VectorAsset } from '@savig/engine';
import { replaceObjectInScene, type SliceCreator } from '../store-internals';
import { selectActiveObjects, selectActiveScope } from '../selectors';

const OP_NAMES: Record<ShapeModifyOp['kind'], string> = { smooth: 'smooth', straighten: 'straighten', optimize: 'optimize', expand: 'expand' };

export const createShapeModifySlice: SliceCreator<'modifyShape'> = (set, get) => ({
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
});
