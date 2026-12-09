import { useEffect } from 'react';
import { nativeMenuVM, runCommandById, textEditActionFor, type CommandHost } from '@savig/ui-core';
import { useEditor } from '../store/store';
import { isMac } from '../platform';
import { isEditable } from './useKeyboard';


/** The desktop app's native menu bar (Roadmap 14 slice 5): publishes the registry-derived menu
 *  whenever availability changes and runs the chosen command. No-op on the web. */
export function useDesktopMenu(host: CommandHost, blocked: boolean): void {
  useEffect(() => {
    const bridge = window.savigDesktop;
    if (!bridge) return;
    let last = '';
    let timer: ReturnType<typeof setTimeout> | null = null;
    const publish = (): void => {
      timer = null;
      const menu = nativeMenuVM(useEditor.getState(), { isMac });
      const key = JSON.stringify(menu);
      if (key === last) return;
      last = key;
      bridge.setMenu(menu);
    };
    publish();
    // Availability follows the selection, tool and history: refresh after edits settle.
    const unsub = useEditor.subscribe(() => {
      if (!timer) timer = setTimeout(publish, 100);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const bridge = window.savigDesktop;
    if (!bridge) return;
    return bridge.onMenuCommand((id) => {
      // Clipboard and undo items act on a focused text field, not the document (the menu catches
      // these keys whenever the page lets them through, as it does inside fields).
      const fieldAction = isEditable(document.activeElement) ? textEditActionFor(id) : null;
      if (fieldAction) {
        // execCommand is deprecated but remains the only way to drive a field's own undo/clipboard.
        document.execCommand(fieldAction);
        return;
      }
      if (blocked) return; // an overlay owns input, as for the keyboard
      runCommandById(id, useEditor.getState(), host);
    });
  }, [host, blocked]);
}
