import { platformHost } from '@savig/services';
import { documentTitleVM } from '@savig/ui-core';
import { selectDocumentDirty } from '@savig/editor-state';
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
 *  confirm when there is content to lose, then reset. */
export async function requestNewProject(): Promise<void> {
  if (await confirmReplaceProject('Starting a new project replaces your current one. Continue?')) {
    useEditor.getState().newProject();
  }
}
