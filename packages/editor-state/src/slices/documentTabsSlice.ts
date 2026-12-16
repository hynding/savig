// Document tabs (roadmap 18, spec 2026-12-16-document-tabs): several documents open at once, one
// active. The active document's state is the store itself, so nothing else in the editor needs to
// know about tabs; a background tab keeps a snapshot of its DOCUMENT_KEYS until switched to.
import { selectDocumentDirty } from '../selectors';
import { DOCUMENT_KEYS, type DocumentSnapshot, type DocumentTab, type EditorState, type SliceCreator, type StoreGet } from '../store-internals';

let nextTab = 2;
const newTabId = (): string => `doc-${nextTab++}`;

function snapshotOf(s: EditorState): DocumentSnapshot {
  const snap: Record<string, unknown> = {};
  for (const k of DOCUMENT_KEYS) snap[k] = s[k];
  return snap as DocumentSnapshot;
}

/** Edit modes that point into the open document: they end when another document comes forward. */
const MODES_OFF = {
  playing: false,
  textEdit: null,
  buttonPreviewState: null,
  warpMode: null,
  weightPaint: null,
  shapeBuilder: null,
  penDrafting: false,
  correspondenceEditing: false,
  previewMode: false,
  masterPreview: false,
} satisfies Partial<EditorState>;

/** An Untitled nobody has touched: opening a file can take its place instead of adding a tab. */
function isPristine(s: EditorState): boolean {
  const p = s.history.present;
  return !s.documentFile && !s.cloudProjectId && s.history.past.length === 0 && s.history.future.length === 0
    && p.objects.length === 0 && p.assets.length === 0 && !selectDocumentDirty(s);
}

/** The active tab's snapshot taken, so another document can take the store. */
function stashActive(get: StoreGet): DocumentTab[] {
  const s = get();
  const snap = snapshotOf(s);
  return s.documentTabs.map((t) => (t.id === s.activeDocumentId ? { id: t.id, snapshot: snap } : t));
}

type TabKeys = 'documentTabs' | 'activeDocumentId' | 'newDocumentTab' | 'openDocumentTab' | 'switchDocumentTab' | 'closeDocumentTab' | 'cycleDocumentTab';

export const createDocumentTabsSlice: SliceCreator<TabKeys> = (set, get) => ({
  documentTabs: [{ id: 'doc-1' }],
  activeDocumentId: 'doc-1',

  newDocumentTab() {
    const tabs = stashActive(get);
    const id = newTabId();
    get().newProject();
    set({ documentTabs: [...tabs, { id }], activeDocumentId: id, ...MODES_OFF });
  },

  openDocumentTab(project, binaries, file) {
    if (isPristine(get())) {
      get().setProject(project, binaries, file);
      return;
    }
    const tabs = stashActive(get);
    const id = newTabId();
    get().setProject(project, binaries, file);
    set({ documentTabs: [...tabs, { id }], activeDocumentId: id, ...MODES_OFF });
  },

  switchDocumentTab(id) {
    const s = get();
    if (id === s.activeDocumentId) return;
    const target = s.documentTabs.find((t) => t.id === id);
    if (!target?.snapshot) return;
    const tabs = stashActive(get).map((t) => (t.id === id ? { id } : t));
    set({ ...target.snapshot, documentTabs: tabs, activeDocumentId: id, ...MODES_OFF });
  },

  closeDocumentTab(id) {
    const s = get();
    const at = s.documentTabs.findIndex((t) => t.id === id);
    if (at < 0) return;
    if (s.documentTabs.length === 1) {
      get().newProject();
      set({ ...MODES_OFF });
      return;
    }
    if (id === s.activeDocumentId) {
      const neighbour = s.documentTabs[at + 1] ?? s.documentTabs[at - 1];
      get().switchDocumentTab(neighbour.id);
    }
    set({ documentTabs: get().documentTabs.filter((t) => t.id !== id) });
  },

  cycleDocumentTab(step) {
    const s = get();
    const n = s.documentTabs.length;
    if (n < 2) return;
    const at = s.documentTabs.findIndex((t) => t.id === s.activeDocumentId);
    get().switchDocumentTab(s.documentTabs[(at + step + n) % n].id);
  },
});
