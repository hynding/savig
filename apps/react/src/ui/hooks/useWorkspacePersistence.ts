import { useEffect } from 'react';
import { useEditor } from '../store/store';

export const WORKSPACE_KEY = 'savig-workspace';
/** Saved, named layouts (roadmap 20, slice 2). */
export const SAVED_WORKSPACES_KEY = 'savig-workspaces';

/** Workspaces (roadmap 20): load the layout and the saved layouts from browser storage on mount,
 *  save them whenever they change, and follow another tab's change. Best-effort: blocked storage
 *  keeps the default. */
export function useWorkspacePersistence(storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  useEffect(() => {
    const read = (key: string, apply: (v: unknown) => void) => {
      try {
        const text = storage?.getItem(key);
        if (text) apply(JSON.parse(text));
      } catch {
        // Unreadable: keep what we have.
      }
    };
    const loadLayout = () => read(WORKSPACE_KEY, (v) => useEditor.getState().setWorkspace(v));
    const loadSaved = () => read(SAVED_WORKSPACES_KEY, (v) => useEditor.getState().setSavedWorkspaces(v));
    loadLayout();
    loadSaved();
    let last = useEditor.getState().workspace;
    let lastSaved = useEditor.getState().savedWorkspaces;
    const write = (key: string, value: unknown) => {
      try {
        storage?.setItem(key, JSON.stringify(value));
      } catch {
        // Full or blocked storage: the layout still applies for this session.
      }
    };
    const unsub = useEditor.subscribe((s) => {
      if (s.workspace !== last) {
        last = s.workspace;
        write(WORKSPACE_KEY, last);
      }
      if (s.savedWorkspaces !== lastSaved) {
        lastSaved = s.savedWorkspaces;
        write(SAVED_WORKSPACES_KEY, lastSaved);
      }
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === WORKSPACE_KEY) loadLayout();
      if (e.key === SAVED_WORKSPACES_KEY) loadSaved();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, [storage]);
}
