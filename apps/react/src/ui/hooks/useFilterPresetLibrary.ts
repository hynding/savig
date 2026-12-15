import { useEffect } from 'react';
import { createFilterPresetLibraryStore, FILTER_PRESET_LIBRARY_KEY } from '@savig/services';
import type { FilterPresetLibraryStore } from '@savig/services';
import { useEditor } from '../store/store';

/** Filter presets (spec 2026-12-15-filter-presets): loads the user's filter presets from browser
 *  storage on mount, saves them whenever they change, and reloads on another tab's change. */
export function useFilterPresetLibrary(store?: FilterPresetLibraryStore): void {
  useEffect(() => {
    const lib = store ?? createFilterPresetLibraryStore();
    let loading = false;
    let last = useEditor.getState().filterPresetLibrary;
    const load = () => {
      loading = true;
      useEditor.getState().setFilterPresetLibrary(lib.load());
      loading = false;
      last = useEditor.getState().filterPresetLibrary;
    };
    load();
    const unsub = useEditor.subscribe((s) => {
      if (s.filterPresetLibrary === last || loading) return;
      last = s.filterPresetLibrary;
      if (!lib.save(last)) useEditor.getState().pushToast('error', 'Could not save your filter presets in this browser (storage is full or blocked).');
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === FILTER_PRESET_LIBRARY_KEY) load();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, [store]);
}
