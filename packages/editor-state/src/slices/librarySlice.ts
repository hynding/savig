// Library management (roadmap 17, spec 2026-12-15-library-management): thin store wrappers over the
// engine's pure library operations. Each is one undo step.
import { createEmptySymbol, rescaleAnchor, deleteLibraryItems, duplicateSymbol, replaceBitmap, setBitmapSmoothing, unusedLibraryItems } from '@savig/engine';
import type { SliceCreator } from '../store-internals';
import { selectActiveObjects } from '../selectors';

type LibraryKeys = 'duplicateSymbol' | 'newSymbol' | 'deleteUnusedItems' | 'replaceBitmap' | 'setBitmapSmoothing' | 'swapBitmap';

export const createLibrarySlice: SliceCreator<LibraryKeys> = (_set, get) => ({
  duplicateSymbol(symId) {
    const project = get().history.present;
    if (!project.assets.some((a) => a.id === symId && a.kind === 'symbol')) return undefined;
    const r = duplicateSymbol(project, symId);
    get().commit(r.project);
    return r.id;
  },

  newSymbol(name, folderId) {
    const project = get().history.present;
    const folder = folderId && (project.libraryFolders ?? []).some((f) => f.id === folderId) ? folderId : undefined;
    const r = createEmptySymbol(project, { name, ...(folder ? { folderId: folder } : {}) });
    get().commit(r.project);
    get().enterSymbol(r.id);
    return r.id;
  },

  deleteUnusedItems() {
    const project = get().history.present;
    const ids = unusedLibraryItems(project);
    if (ids.length === 0) {
      get().pushToast('info', 'Every library item is in use.');
      return 0;
    }
    get().commit(deleteLibraryItems(project, ids));
    get().pushToast('info', `Deleted ${ids.length} unused item${ids.length === 1 ? '' : 's'}.`);
    return ids.length;
  },

  replaceBitmap(imageId, image) {
    const project = get().history.present;
    if (!project.assets.some((a) => a.id === imageId && a.kind === 'image')) return;
    get().commit(replaceBitmap(project, imageId, image));
  },

  setBitmapSmoothing(imageId, smoothing) {
    const project = get().history.present;
    if (!project.assets.some((a) => a.id === imageId && a.kind === 'image')) return;
    const next = setBitmapSmoothing(project, imageId, smoothing);
    if (next !== project) get().commit(next);
  },

  swapBitmap(objectId, imageId) {
    const s = get();
    const project = s.history.present;
    const target = project.assets.find((a) => a.id === imageId);
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === objectId);
    const current = obj && project.assets.find((a) => a.id === obj.assetId);
    if (!obj || !target || target.kind !== 'image' || current?.kind !== 'image' || current.id === imageId) return;
    // Keep the pivot at the same place in the box, so the picture stays put.
    const sx = target.width / current.width;
    const sy = target.height / current.height;
    get().commitActiveScene(objects.map((o) => (o.id === objectId ? rescaleAnchor({ ...o, assetId: imageId }, sx, sy) : o)));
  },
});
