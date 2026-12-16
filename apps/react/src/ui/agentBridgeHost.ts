// The editor side of the live agent bridge (roadmap 15 slice 8). The desktop main process forwards
// each bridge request here; this answers from the store. Every agent edit is checked against the
// revision it was made on (a user edit in between is a conflict the agent retries), sanitized like
// a file being opened, and committed as one named History step.
import type { AgentBridgeHistory, AgentBridgeHost } from '@savig/services';
import { agentHistoryLabel, migrateProject } from '@savig/services';
import { selectActiveSceneId, selectDocumentDirty } from '@savig/editor-state';
import { documentTabsVM } from '@savig/ui-core';
import type { Project } from '@savig/engine';
import { useEditor } from './store/store';

export interface EditorAgentHost extends AgentBridgeHost {
  /** Stops counting revisions. */
  dispose(): void;
}

export function createEditorAgentHost(store: typeof useEditor = useEditor): EditorAgentHost {
  // Revision: bumps whenever the document changes, whoever changed it.
  let revision = 1;
  let seen = store.getState().history.present;
  const unsub = store.subscribe((s) => {
    if (s.history.present !== seen) {
      seen = s.history.present;
      revision += 1;
    }
  });

  const history = (): AgentBridgeHistory => {
    const s = store.getState();
    return { labels: [...s.historyLabels.past, s.historyLabels.present], redoable: s.historyLabels.future.length, revision };
  };

  const documentNow = () => {
    const s = store.getState();
    return {
      revision,
      name: s.documentFile?.name ?? s.history.present.meta.name,
      project: s.history.present,
      sceneId: selectActiveSceneId(s),
      dirty: selectDocumentDirty(s),
      documentId: s.activeDocumentId,
    };
  };

  return {
    async getDocument() {
      return documentNow();
    },
    async apply({ baseRevision, project, label, documentId }) {
      // Document tabs (roadmap 18): an edit made on another tab never lands on the one in front.
      if (documentId !== undefined && documentId !== store.getState().activeDocumentId) {
        return { ok: false, revision, reason: 'the user switched to another document tab' };
      }
      if (baseRevision !== revision) return { ok: false, revision, reason: 'the document changed since the agent read it' };
      let next: Project;
      try {
        // Same checks as opening a file: an agent's project is untrusted input.
        next = migrateProject(structuredClone(project));
      } catch (e) {
        return { ok: false, revision, reason: e instanceof Error ? e.message : String(e) };
      }
      store.getState().applyExternalEdit(next, agentHistoryLabel(label));
      return { ok: true, revision };
    },
    async undo(steps) {
      for (let i = 0; i < steps && store.getState().history.past.length; i++) store.getState().undo();
      return history();
    },
    async redo(steps) {
      for (let i = 0; i < steps && store.getState().history.future.length; i++) store.getState().redo();
      return history();
    },
    async history() {
      return history();
    },
    async listDocuments() {
      return documentTabsVM(store.getState());
    },
    async switchDocument(id) {
      if (!store.getState().documentTabs.some((t) => t.id === id)) throw new Error(`no open document "${id}"`);
      store.getState().switchDocumentTab(id);
      return documentNow();
    },
    dispose: unsub,
  };
}
