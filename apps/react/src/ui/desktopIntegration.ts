// Desktop-only document lifecycle (Roadmap 14 slice 4): keeps the window told about unsaved
// changes, opens files the OS hands the app, and answers the close prompt. Started once from
// main.tsx when the preload bridge is present; the web never loads any of this behaviour.
import type { SavigDesktopBridge } from '@savig/services';
import { selectDocumentDirty } from '@savig/editor-state';
import { useEditor } from './store/store';
import { openFileAsDocument } from './fileOps';
import { confirmDiscardChanges } from './confirmReplace';

export function startDesktopIntegration(bridge: SavigDesktopBridge): () => void {
  // Window state: unsaved changes (close prompt + macOS title-bar dot) and the document's path.
  let last = '';
  const push = (): void => {
    const s = useEditor.getState();
    const state = { dirty: selectDocumentDirty(s), ...(s.documentFile?.path ? { path: s.documentFile.path } : {}) };
    const key = JSON.stringify(state);
    if (key === last) return;
    last = key;
    bridge.setDocumentState(state);
  };
  push();
  const unsubStore = useEditor.subscribe(push);

  // A file the app was launched with opens straight away: nothing has been edited yet.
  void bridge.takePendingOpen().then((file) => {
    if (file) void openFileAsDocument(file, { ask: false });
  });
  // Files opened later (double-click while running, Open Recent) offer to save changes first.
  const unsubOpen = bridge.onOpenFile((file) => void openFileAsDocument(file, { ask: true }));

  // Closing with unsaved changes: Save / Don't Save / Cancel, then let the close go ahead.
  const unsubClose = bridge.onCloseRequested(() => {
    void confirmDiscardChanges().then((ok) => {
      if (ok) bridge.closeConfirmed();
    });
  });

  return () => {
    unsubStore();
    unsubOpen();
    unsubClose();
  };
}
