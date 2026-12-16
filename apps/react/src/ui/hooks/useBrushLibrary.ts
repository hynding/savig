import { useEffect } from 'react';
import { createBrushLibraryStore, BRUSH_LIBRARY_KEY } from '@savig/services';
import type { BrushLibraryStore } from '@savig/services';
import { useEditor } from '../store/store';

/** Brush library (roadmap 18): loads the user's brushes from browser storage on mount, saves them
 *  whenever they change, and reloads on another tab's change. */
export function useBrushLibrary(store?: BrushLibraryStore): void {
  useEffect(() => {
    const lib = store ?? createBrushLibraryStore();
    let loading = false;
    let last = useEditor.getState().brushLibrary;
    const load = () => {
      loading = true;
      useEditor.getState().setBrushLibrary(lib.load());
      loading = false;
      last = useEditor.getState().brushLibrary;
    };
    load();
    const unsub = useEditor.subscribe((s) => {
      if (s.brushLibrary === last || loading) return;
      last = s.brushLibrary;
      if (!lib.save(last)) useEditor.getState().pushToast('error', 'Could not save your brushes in this browser (storage is full or blocked).');
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === BRUSH_LIBRARY_KEY) load();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, [store]);
}
