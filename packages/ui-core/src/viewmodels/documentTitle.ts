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

export interface DocumentTabVM {
  id: string;
  name: string;
  dirty: boolean;
  active: boolean;
}

/** The tab strip (roadmap 18 document tabs): one entry per open document, in order. A string-only
 *  list, so callers compare it with a key. */
export function documentTabsVM(s: EditorState): DocumentTabVM[] {
  return s.documentTabs.map((t) => {
    if (!t.snapshot) return { id: t.id, name: documentTitleVM(s).name, dirty: selectDocumentDirty(s), active: true };
    const snap = t.snapshot;
    const name = snap.documentFile?.name.replace(/\.savig$/i, '') || snap.history.present.meta.name || 'Untitled';
    return { id: t.id, name, dirty: snap.history.present !== snap.savedProject, active: false };
  });
}
