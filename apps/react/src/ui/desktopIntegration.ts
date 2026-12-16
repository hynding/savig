// Desktop-only document lifecycle (Roadmap 14 slice 4): keeps the window told about unsaved
// changes, opens files the OS hands the app, and answers the close prompt. Started once from
// main.tsx when the preload bridge is present; the web never loads any of this behaviour.
import type { SavigDesktopBridge } from '@savig/services';
import { selectAnyDocumentDirty } from '@savig/editor-state';
import { useEditor } from './store/store';
import { openFileAsDocument } from './fileOps';
import { confirmDiscardAllChanges } from './confirmReplace';
import { whenAutosaveRecovered } from './hooks/useAutosave';
import { createEditorAgentHost } from './agentBridgeHost';

export function startDesktopIntegration(bridge: SavigDesktopBridge, whenRecovered: () => Promise<void> = whenAutosaveRecovered): () => void {
  // Window state: unsaved changes (close prompt + macOS title-bar dot) and the document's path.
  let last = '';
  const push = (): void => {
    const s = useEditor.getState();
    const state = { dirty: selectAnyDocumentDirty(s), ...(s.documentFile?.path ? { path: s.documentFile.path } : {}) };
    const key = JSON.stringify(state);
    if (key === last) return;
    last = key;
    bridge.setDocumentState(state);
  };
  push();
  const unsubStore = useEditor.subscribe(push);

  // A file the app was launched with opens once crash recovery has run, in a tab of its own beside
  // any recovered draft (an empty Untitled is simply replaced).
  void whenRecovered()
    .then(() => bridge.takePendingOpen())
    .then((file) => {
      if (file) void openFileAsDocument(file);
    });
  // Files opened later (double-click while running, Open Recent) open in their own tab too.
  const unsubOpen = bridge.onOpenFile((file) => void openFileAsDocument(file));

  // Closing with unsaved changes: Save / Don't Save / Cancel, then let the close go ahead.
  const unsubClose = bridge.onCloseRequested(() => {
    void confirmDiscardAllChanges().then((ok) => {
      if (ok) bridge.closeConfirmed();
    });
  });

  // Live agent bridge (roadmap 15 slice 8): main forwards agent requests while the user has
  // allowed agent connections; agent edits land as named History steps.
  const agent = createEditorAgentHost();
  const unsubAgent = bridge.onAgentRequest(async (op, payload) => {
    switch (op) {
      case 'getDocument':
        return agent.getDocument();
      case 'apply':
        return agent.apply(payload as Parameters<typeof agent.apply>[0]);
      case 'undo':
        return agent.undo(typeof payload === 'number' ? payload : 1);
      case 'redo':
        return agent.redo(typeof payload === 'number' ? payload : 1);
      case 'history':
        return agent.history();
      case 'listDocuments':
        return agent.listDocuments!();
      case 'switchDocument':
        return agent.switchDocument!(String(payload));
      default:
        throw new Error(`unknown agent request "${op}"`);
    }
  });

  return () => {
    unsubAgent();
    agent.dispose();
    unsubStore();
    unsubOpen();
    unsubClose();
  };
}
