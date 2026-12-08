import { selectDocumentDirty } from '@savig/editor-state';
import type { EditorState } from '@savig/editor-state';

export interface DocumentTitleVM {
  /** The document's display name: its file name without the extension, else the project name. */
  name: string;
  dirty: boolean;
  /** Window / tab title, e.g. "Film — Edited — Savig". */
  title: string;
}

/** Title for the window or browser tab (Roadmap 14 slice 3). A string-only VM, so callers can
 *  compare it cheaply. */
export function documentTitleVM(s: EditorState): DocumentTitleVM {
  const fileName = s.documentFile?.name.replace(/\.savig$/i, '');
  const name = fileName || s.history.present.meta.name || 'Untitled';
  const dirty = selectDocumentDirty(s);
  return { name, dirty, title: `${name}${dirty ? ' — Edited' : ''} — Savig` };
}
