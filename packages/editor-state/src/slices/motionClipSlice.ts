// Copy Motion / Paste Motion / Paste Properties (roadmap 19, spec 2026-12-16-paste-motion-design).
// The clip lives in the store, not in a project, so it survives switching documents and is never
// saved. The math is the engine's motionClip.ts, shared with the agent builders.
import { copyMotionClip, pasteMotionClip } from '@savig/engine';
import { lockedInScene, type SliceCreator } from '../store-internals';
import { selectActiveObjects } from '../selectors';

export const createMotionClipSlice: SliceCreator<'copyMotion' | 'pasteMotion'> = (set, get) => ({
  copyMotion() {
    const s = get();
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) {
      get().pushToast('info', 'Select an object to copy its motion.');
      return false;
    }
    set({ motionClipboard: copyMotionClip(obj, s.time) });
    return true;
  },

  pasteMotion(opts) {
    const s = get();
    const clip = s.motionClipboard;
    if (!clip) {
      get().pushToast('info', 'Copy Motion from an object first.');
      return 0;
    }
    const objects = selectActiveObjects(s);
    const ids = new Set(s.selectedObjectIds.length ? s.selectedObjectIds : s.selectedObjectId ? [s.selectedObjectId] : []);
    const fps = s.history.present.meta.fps;
    let n = 0;
    const next = objects.map((o) => {
      if (!ids.has(o.id) || lockedInScene(objects, o)) return o;
      n++;
      return pasteMotionClip(o, clip, { start: s.time, fps, parts: opts?.parts, staticValues: opts?.staticValues });
    });
    if (n) get().commitActiveScene(next);
    else get().pushToast('info', 'Select the objects to paste the motion onto.');
    return n;
  },
});
