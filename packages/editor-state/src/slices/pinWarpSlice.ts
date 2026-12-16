// Asset Warp (roadmap 18, spec 2026-12-16-asset-warp-design): pins on the selected drawing. Adding
// the first pin turns a rect/ellipse into a dense path; dragging a pin bends the drawing; with
// auto-key on (or once a pin is keyed) the move is keyed at the playhead. Each edit is one undo step.
import { addWarpPin, moveWarpPin, newId, removeWarpPin, snapToFrame } from '@savig/engine';
import { selectActiveObjects, selectActiveScope } from '../selectors';
import { replaceObjectInScene, withSceneObjects, type SliceCreator } from '../store-internals';

export const createPinWarpSlice: SliceCreator<'addWarpPinAt' | 'moveWarpPinTo' | 'removeWarpPin'> = (_set, get) => ({
  addWarpPinAt(p) {
    const s = get();
    const id = s.selectedObjectId;
    if (!id || s.selectedObjectIds.length !== 1) return null;
    const project = s.history.present;
    const pinId = newId();
    const r = addWarpPin(selectActiveObjects(s), project.assets, id, p, { id: pinId, time: snapToFrame(s.time, project.meta.fps) });
    if ('error' in r) {
      s.pushToast('info', r.error);
      return null;
    }
    get().commit({ ...withSceneObjects(project, selectActiveScope(s), r.objects), assets: r.assets });
    return pinId;
  },
  moveWarpPinTo(pinId, p) {
    const s = get();
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    const pin = obj?.pinWarp?.pins.find((x) => x.id === pinId);
    if (!obj || !pin) return;
    const project = s.history.present;
    const keyed = s.autoKey || !!pin.xTrack?.length || !!pin.yTrack?.length;
    const next = moveWarpPin(obj, pinId, p, keyed ? snapToFrame(s.time, project.meta.fps) : undefined);
    get().commit(replaceObjectInScene(project, selectActiveScope(s), next));
  },
  removeWarpPin(pinId) {
    const s = get();
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj?.pinWarp?.pins.some((x) => x.id === pinId)) return;
    get().commit(replaceObjectInScene(s.history.present, selectActiveScope(s), removeWarpPin(obj, pinId)));
  },
});
