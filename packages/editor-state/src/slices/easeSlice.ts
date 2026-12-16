// Saved eases (roadmap 18, spec 2026-12-16-saved-eases-design): named custom curves kept in the
// document. Each save or delete is one undo step; applying a saved ease is just setting the key's
// easing to its curve (no link is stored).
import { deleteEase, newId, saveEase } from '@savig/engine';
import type { SliceCreator } from '../store-internals';

export const createEaseSlice: SliceCreator<'saveEase' | 'deleteEase'> = (_set, get) => ({
  saveEase(name, easing) {
    try {
      get().commit(saveEase(get().history.present, name, easing, newId()));
    } catch (e) {
      get().pushToast('error', e instanceof Error ? e.message : String(e));
    }
  },
  deleteEase(id) {
    const project = get().history.present;
    const next = deleteEase(project, id);
    if (next !== project) get().commit(next);
  },
});
