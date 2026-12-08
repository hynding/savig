import { platformHost } from '@savig/services';
import { useEditor } from './store/store';

/** Gate for actions that discard the current project (New, template load, cloud open): true when
 *  the project is pristine (nothing to lose) or the user confirms through the platform's dialog
 *  (window.confirm on the web, a native sheet on desktop). Content = any objects or assets; one
 *  autosave debounce after the replacement the old project is gone for good. */
export async function confirmReplaceProject(message: string): Promise<boolean> {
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
