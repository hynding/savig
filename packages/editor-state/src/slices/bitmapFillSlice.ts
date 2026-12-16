// Bitmap fills (roadmap 18, spec 2026-12-16-bitmap-fills-design): fill the selected shapes with a
// library picture. The fill lives on the shape's style (like a static gradient), so it isn't keyed.
import { setBitmapFill, type BitmapFill, type Project } from '@savig/engine';
import { selectActiveObjects } from '../selectors';
import type { SliceCreator } from '../store-internals';

export const createBitmapFillSlice: SliceCreator<'setBitmapFill'> = (_set, get) => ({
  setBitmapFill(patch) {
    const s = get();
    const ids = new Set(s.selectedObjectIds.length ? s.selectedObjectIds : s.selectedObjectId ? [s.selectedObjectId] : []);
    const objects = selectActiveObjects(s).filter((o) => ids.has(o.id));
    let project: Project = s.history.present;
    const done = new Set<string>();
    try {
      for (const o of objects) {
        const asset = project.assets.find((a) => a.id === o.assetId);
        if (asset?.kind !== 'vector' || done.has(asset.id)) continue;
        done.add(asset.id);
        if (patch === null) {
          if (asset.style.fillBitmap) project = setBitmapFill(project, asset.id, null);
          continue;
        }
        const imageId = patch.imageId ?? asset.style.fillBitmap?.imageId;
        if (!imageId) continue;
        const next: BitmapFill = { ...asset.style.fillBitmap, ...patch, imageId };
        project = setBitmapFill(project, asset.id, next);
      }
    } catch (e) {
      get().pushToast('error', e instanceof Error ? e.message : String(e));
      return;
    }
    if (project !== s.history.present) get().commit(project);
  },
});
