// Filter presets (spec 2026-12-15-filter-presets): save the selected object's filter stack as a
// named preset in the personal library (outside the project and its undo history), apply a preset
// to every selected object in one undo step, and share presets as packs.
import {
  applyFilterPreset as applyPresetTo,
  createFilterPresetPack,
  filterPresetFromObject,
  findFilterPreset,
  isLockedInTree,
  mergeFilterPresets,
  newId,
  readFilterPresetPack,
} from '@savig/engine';
import { selectActiveObjects, selectActiveScope } from '../selectors';
import { replaceObjectInScene, type SliceCreator } from '../store-internals';

type FilterPresetKeys =
  | 'saveFilterPreset'
  | 'applyFilterPreset'
  | 'renameFilterPreset'
  | 'deleteFilterPreset'
  | 'setFilterPresetLibrary'
  | 'importFilterPresetPack'
  | 'filterPresetPack';

export const createFilterPresetSlice: SliceCreator<FilterPresetKeys> = (set, get) => ({
  saveFilterPreset(name) {
    const s = get();
    if (s.selectedObjectIds.length !== 1) return null;
    const obj = selectActiveObjects(s).find((o) => o.id === s.selectedObjectId);
    if (!obj) return null;
    const id = `custom-${newId()}`;
    const preset = filterPresetFromObject(obj, name.trim() || `${obj.name || 'Object'} filters`, id, s.time);
    if (!preset) return null;
    set({ filterPresetLibrary: [...s.filterPresetLibrary, preset] });
    return id;
  },

  applyFilterPreset(presetId, mode = 'replace') {
    const s = get();
    const preset = findFilterPreset(presetId, s.filterPresetLibrary);
    if (!preset || !s.selectedObjectIds.length) return 0;
    const objects = selectActiveObjects(s);
    const byId = new Map(objects.map((o) => [o.id, o]));
    const scope = selectActiveScope(s);
    let project = s.history.present;
    let changed = 0;
    for (const id of s.selectedObjectIds) {
      const obj = byId.get(id);
      if (!obj || isLockedInTree(obj, byId)) continue;
      project = replaceObjectInScene(project, scope, applyPresetTo(obj, preset, mode, newId));
      changed++;
    }
    if (changed) get().commit(project);
    return changed;
  },

  renameFilterPreset(id, name) {
    const trimmed = name.trim();
    const lib = get().filterPresetLibrary;
    if (!trimmed || !lib.some((p) => p.id === id && p.name !== trimmed)) return;
    set({ filterPresetLibrary: lib.map((p) => (p.id === id ? { ...p, name: trimmed } : p)) });
  },

  deleteFilterPreset(id) {
    const lib = get().filterPresetLibrary;
    if (lib.some((p) => p.id === id)) set({ filterPresetLibrary: lib.filter((p) => p.id !== id) });
  },

  setFilterPresetLibrary(presets) {
    set({ filterPresetLibrary: [...presets] });
  },

  importFilterPresetPack(json) {
    const { presets, added, skipped } = mergeFilterPresets(get().filterPresetLibrary, readFilterPresetPack(json), newId);
    if (added) set({ filterPresetLibrary: presets });
    return { added, skipped };
  },

  filterPresetPack(name) {
    return createFilterPresetPack(get().filterPresetLibrary, name);
  },
});
