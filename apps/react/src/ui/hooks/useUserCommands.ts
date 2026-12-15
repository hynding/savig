import { useEffect } from 'react';
import { createUserCommandsStore, KEY_BINDINGS_KEY, SAVED_COMMANDS_KEY, type UserCommandsStore } from '@savig/services';
import { useEditor } from '../store/store';

/** Keyboard shortcut overrides and saved commands (roadmap 17): load from browser storage on
 *  mount, save on change, and pick up changes made in another tab. */
export function useUserCommands(store?: UserCommandsStore): void {
  useEffect(() => {
    const lib = store ?? createUserCommandsStore();
    let loading = false;
    let lastBindings = useEditor.getState().keyBindings;
    let lastSaved = useEditor.getState().savedCommands;
    const load = () => {
      loading = true;
      const { keyBindings, savedCommands } = lib.load();
      useEditor.getState().setKeyBindings(keyBindings);
      useEditor.getState().setSavedCommands(savedCommands);
      loading = false;
      lastBindings = useEditor.getState().keyBindings;
      lastSaved = useEditor.getState().savedCommands;
    };
    load();
    const unsub = useEditor.subscribe((s) => {
      if (loading) return;
      let ok = true;
      if (s.keyBindings !== lastBindings) {
        lastBindings = s.keyBindings;
        ok = lib.saveKeyBindings(lastBindings) && ok;
      }
      if (s.savedCommands !== lastSaved) {
        lastSaved = s.savedCommands;
        ok = lib.saveSavedCommands(lastSaved) && ok;
      }
      if (!ok) useEditor.getState().pushToast('error', 'Could not save your shortcuts and commands in this browser (storage is full or blocked).');
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY_BINDINGS_KEY || e.key === SAVED_COMMANDS_KEY) load();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, [store]);
}
