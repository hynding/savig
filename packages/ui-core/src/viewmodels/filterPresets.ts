// Filter presets (spec 2026-12-15-filter-presets): the Inspector's preset picker — built-ins and the
// user's own presets, whether the selection can take one, and whether the selected object's
// filter stack can be saved as one.
import { BUILTIN_FILTER_PRESETS, isLockedInTree, type FilterPreset } from '@savig/engine';
import { selectActiveObjects, type EditorState } from '@savig/editor-state';
import { FILTER_KIND_LABELS } from './inspector';

export interface FilterPresetRowVM {
  id: string;
  name: string;
  /** e.g. "Glow + Glow". */
  summary: string;
  builtin: boolean;
}

export interface FilterPresetsVM {
  builtins: FilterPresetRowVM[];
  mine: FilterPresetRowVM[];
  /** Some selected object is unlocked: a preset can be applied. */
  canApply: boolean;
  /** Exactly one object with filters is selected: its stack can be saved. */
  canSave: boolean;
}

const row = (p: FilterPreset, builtin: boolean): FilterPresetRowVM => ({
  id: p.id,
  name: p.name,
  summary: p.filters.map((f) => FILTER_KIND_LABELS[f.kind]).join(' + '),
  builtin,
});

export function filterPresetsViewModel(s: EditorState): FilterPresetsVM {
  const objects = selectActiveObjects(s);
  const byId = new Map(objects.map((o) => [o.id, o]));
  const selected = s.selectedObjectIds.map((id) => byId.get(id)).filter((o) => o !== undefined);
  return {
    builtins: BUILTIN_FILTER_PRESETS.map((p) => row(p, true)),
    mine: s.filterPresetLibrary.map((p) => row(p, false)),
    canApply: selected.some((o) => !isLockedInTree(o, byId)),
    canSave: selected.length === 1 && (selected[0].filters?.length ?? 0) > 0,
  };
}

export function filterPresetIntents(s: () => EditorState) {
  return {
    saveFilterPreset: (name: string) => s().saveFilterPreset(name),
    applyFilterPreset: (id: string, mode: 'replace' | 'append' = 'replace') => s().applyFilterPreset(id, mode),
    renameFilterPreset: (id: string, name: string) => s().renameFilterPreset(id, name),
    deleteFilterPreset: (id: string) => s().deleteFilterPreset(id),
    importFilterPresetPack: (json: unknown) => s().importFilterPresetPack(json),
    filterPresetPack: (name?: string) => s().filterPresetPack(name),
    pushToast: (kind: 'info' | 'error', text: string) => s().pushToast(kind, text),
  };
}
