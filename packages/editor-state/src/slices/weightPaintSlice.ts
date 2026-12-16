// Painted weights (roadmap 18, spec 2026-12-16-painted-weights-design): the weight brush state and
// committing a painted stroke. The Stage overlay paints into a working copy and commits once.
import { skinWeightsProblem } from '@savig/engine';
import { selectActiveObjects, selectActiveScope } from '../selectors';
import { replaceObjectInScene, type SliceCreator, type WeightPaintState } from '../store-internals';

export const createWeightPaintSlice: SliceCreator<'setWeightPaint' | 'setSkinWeights'> = (set, get) => ({
  setWeightPaint(paint) {
    if (paint === null) {
      set({ weightPaint: null });
      return;
    }
    const s = get();
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj?.skin?.bones.length) {
      s.pushToast('info', 'Select a drawing bound to bones to paint its weights.');
      return;
    }
    const prev = s.weightPaint;
    const boneId = paint.boneId ?? prev?.boneId ?? obj.skin.bones[0];
    const next: WeightPaintState = {
      boneId: obj.skin.bones.includes(boneId) ? boneId : obj.skin.bones[0],
      radius: Math.min(500, Math.max(1, paint.radius ?? prev?.radius ?? 30)),
      strength: Math.min(1, Math.max(0.01, paint.strength ?? prev?.strength ?? 0.5)),
      mode: paint.mode ?? prev?.mode ?? 'add',
    };
    set({ weightPaint: next, warpMode: null });
  },
  setSkinWeights(objectId, weights) {
    const s = get();
    const obj = selectActiveObjects(s).find((o) => o.id === objectId);
    const asset = obj ? s.history.present.assets.find((a) => a.id === obj.assetId) : undefined;
    if (!obj?.skin || asset?.kind !== 'vector' || !asset.path) return;
    const problem = skinWeightsProblem(obj.skin, asset.path.nodes.length, weights);
    if (problem) {
      s.pushToast('error', `Weights not applied: ${problem}.`);
      return;
    }
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), { ...obj, skin: { ...obj.skin, weights: weights.map((r) => [...r]) } }));
  },
});
