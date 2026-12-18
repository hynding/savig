import { useEffect } from 'react';
import { useEditor } from '../store/store';

export const WORKSPACE_KEY = 'savig-workspace';

/** Workspaces (roadmap 20): load the layout from browser storage on mount, save it whenever it
 *  changes, and follow another tab's change. Best-effort: blocked storage keeps the default. */
export function useWorkspacePersistence(storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  useEffect(() => {
    const load = () => {
      try {
        const text = storage?.getItem(WORKSPACE_KEY);
        if (text) useEditor.getState().setWorkspace(JSON.parse(text));
      } catch {
        // Unreadable: keep what we have.
      }
    };
    load();
    let last = useEditor.getState().workspace;
    const unsub = useEditor.subscribe((s) => {
      if (s.workspace === last) return;
      last = s.workspace;
      try {
        storage?.setItem(WORKSPACE_KEY, JSON.stringify(last));
      } catch {
        // Full or blocked storage: the layout still applies for this session.
      }
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === WORKSPACE_KEY) load();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, [storage]);
}
