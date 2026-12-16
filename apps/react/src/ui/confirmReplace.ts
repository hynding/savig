import { platformHost } from '@savig/services';
import { documentTitleVM } from '@savig/ui-core';
import { selectDocumentDirty, selectDocumentPristine } from '@savig/editor-state';
import { useEditor } from './store/store';
import { saveProject } from './fileOps';

/** Before unsaved changes are thrown away. Hosts with real documents (desktop) ask Save / Don't
 *  Save / Cancel when the document is dirty; Save runs a normal save and goes ahead only if it
 *  completed. Hosts without (the web) go ahead: they keep their own content confirm and autosave. */
export async function confirmDiscardChanges(): Promise<boolean> {
  const host = platformHost();
  if (!host.askToSaveChanges) return true;
  const s = useEditor.getState();
  if (!selectDocumentDirty(s)) return true;
  const answer = await host.askToSaveChanges(documentTitleVM(s).name);
  if (answer === 'cancel') return false;
  if (answer === 'discard') return true;
  return saveProject();
}

/** Gate for actions that discard the current project (New, template load, cloud open, opening
 *  a file): on desktop the Save / Don't Save / Cancel prompt above; on the web true when the
 *  project is pristine (nothing to lose) or the user confirms `message`. Content = any objects or
 *  assets; one autosave debounce after the replacement the old project is gone for good. */
export async function confirmReplaceProject(message: string): Promise<boolean> {
  if (platformHost().askToSaveChanges) return confirmDiscardChanges();
  const p = useEditor.getState().history.present;
  const hasContent = p.objects.length > 0 || p.assets.length > 0;
  return !hasContent || platformHost().confirm(message);
}

/** The one "New project" behavior every entry point shares (toolbar button, palette command):
 *  a new document opens in its own tab (roadmap 18), so nothing is lost and nothing is asked. An
 *  untouched Untitled is simply reset. */
export async function requestNewProject(): Promise<void> {
  const s = useEditor.getState();
  if (selectDocumentPristine(s)) s.newProject();
  else s.newDocumentTab();
}

/** Close a document tab (roadmap 18): bring it forward and offer to save it when it has unsaved
 *  changes (desktop: Save / Don't Save / Cancel; web: a confirm), then close it. */
export async function requestCloseTab(id = useEditor.getState().activeDocumentId): Promise<boolean> {
  const s0 = useEditor.getState();
  if (!s0.documentTabs.some((t) => t.id === id)) return false;
  if (id !== s0.activeDocumentId) {
    const tab = s0.documentTabs.find((t) => t.id === id);
    const snap = tab?.snapshot;
    const dirty = !!snap && snap.history.present !== snap.savedProject;
    if (!dirty) {
      s0.closeDocumentTab(id);
      return true;
    }
    s0.switchDocumentTab(id);
  }
  const s = useEditor.getState();
  if (selectDocumentDirty(s)) {
    const ok = platformHost().askToSaveChanges
      ? await confirmDiscardChanges()
      : await platformHost().confirm(`Close "${documentTitleVM(s).name}" without saving it?`);
    if (!ok) return false;
  }
  useEditor.getState().closeDocumentTab(id);
  return true;
}

/** Before the window closes (desktop): every tab with unsaved changes is brought forward in turn
 *  and offered a save; Cancel on any keeps the window open. */
export async function confirmDiscardAllChanges(): Promise<boolean> {
  const tabs = useEditor.getState().documentTabs.map((t) => t.id);
  for (const id of tabs) {
    const s = useEditor.getState();
    const tab = s.documentTabs.find((t) => t.id === id);
    if (!tab) continue;
    const dirty = tab.snapshot ? tab.snapshot.history.present !== tab.snapshot.savedProject : selectDocumentDirty(s);
    if (!dirty) continue;
    if (tab.snapshot) s.switchDocumentTab(id);
    if (!(await confirmDiscardChanges())) return false;
  }
  return true;
}
