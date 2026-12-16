// Framework-neutral autosave controller (slice 5, group D). Extracted from `hooks/useAutosave.ts`.
// The store is INJECTED (W2), as are the persistence port (`autosaveStore`) and the .savig
// serialization functions (kept injected so this package doesn't depend on @savig/services). The
// debounce timer + the "recovering" guard live in closures; the two React `useEffect`s become
// `recover()` (mount) and `watch()` (returns an unsubscribe) on the adapter side. Best-effort:
// failures degrade silently, exactly as before.
import type { EditorState } from '@savig/editor-state';
import type { Project } from '@savig/engine';

type Binaries = Record<string, Uint8Array>;

/** The persistence backend (createAutosaveStore()) — load the last snapshot, save a new one. */
export interface AutosavePersistence {
  load: () => Promise<Uint8Array | null>;
  save: (bytes: Uint8Array) => void | Promise<void>;
  /** Called right after a recovered project was applied (desktop: re-attach its file). */
  recovered?: () => void;
  /** Called while each recovered document is the active one, with its position in the saved
   *  session (desktop: re-attach that document's file, roadmap 19). */
  recoveredDocument?: (index: number) => void;
}

export interface AutosaveDeps {
  persistence: AutosavePersistence;
  loadSavig: (bytes: Uint8Array) => { project: Project; binaries: Binaries };
  saveSavig: (input: { project: Project; binaries: Binaries }) => Uint8Array;
  /** Several open documents (roadmap 18 document tabs) in one snapshot; absent = the active
   *  document only. */
  saveSession?: (docs: Array<{ project: Project; binaries: Binaries }>, active: number) => Uint8Array;
  loadSession?: (bytes: Uint8Array) => { docs: Array<{ project: Project; binaries: Binaries }>; active: number; order?: number[] };
  delayMs: number;
}

/** The store shape autosave needs — reads + the vanilla `subscribe`. */
export interface AutosaveEditorStore {
  getState: () => EditorState;
  subscribe: (listener: (state: EditorState, prev: EditorState) => void) => () => void;
}

export function makeAutosaveController(store: AutosaveEditorStore, deps: AutosaveDeps) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  // True only while applying a recovered project, so the subscription (which fires synchronously
  // inside setProject) skips re-saving trusted data.
  let recovering = false;

  // Runs the debounced save NOW. Shared by the timer and flush() so both write identical bytes.
  const savePresent = (): void => {
    timer = null;
    const s = store.getState();
    if (deps.saveSession && s.documentTabs.length > 1) {
      // Every tab, so a crash or reload brings them all back.
      const docs = s.documentTabs.map((t) =>
        t.snapshot ? { project: t.snapshot.history.present, binaries: t.snapshot.binaries } : { project: s.history.present, binaries: s.binaries },
      );
      void deps.persistence.save(deps.saveSession(docs, s.documentTabs.findIndex((t) => t.id === s.activeDocumentId)));
      return;
    }
    void deps.persistence.save(deps.saveSavig({ project: s.history.present, binaries: s.binaries }));
  };

  return {
    /** Recover the last autosaved .savig. `isCancelled` lets the adapter abort if it unmounts
     *  before the async load resolves (matches the original effect's `cancelled` flag). */
    async recover(isCancelled: () => boolean = () => false): Promise<void> {
      const before = store.getState().history.present;
      const bytes = await deps.persistence.load();
      if (isCancelled() || !bytes) return;
      // The user may have edited or loaded another project while the async read was in
      // flight — applying the recovered bytes now would clobber that work. Only recover
      // into a document that is still exactly the one we started loading against.
      if (store.getState().history.present !== before) return;
      try {
        const session = deps.loadSession ? deps.loadSession(bytes) : { docs: [deps.loadSavig(bytes)], active: 0 };
        recovering = true;
        const ids: string[] = [];
        const order = 'order' in session && session.order ? session.order : session.docs.map((_d, i) => i);
        session.docs.forEach((doc, i) => {
          if (i > 0) store.getState().newDocumentTab();
          store.getState().setProject(doc.project, doc.binaries);
          ids.push(store.getState().activeDocumentId);
          // Each document gets its own file link back while it is the active one.
          deps.persistence.recoveredDocument?.(order[i] ?? i);
        });
        if (ids.length > 1) store.getState().switchDocumentTab(ids[session.active] ?? ids[0]);
        deps.persistence.recovered?.();
        recovering = false;
      } catch {
        /* corrupt autosave: ignore, keep the fresh project */
        recovering = false;
      }
    },

    /** Debounce-save on every document (history) change. Returns an unsubscribe that also clears
     *  any pending save. */
    watch(): () => void {
      const unsub = store.subscribe((state, prev) => {
        // Edits, tabs, and (roadmap 19) a save or a new file link, so the draft's per-document
        // file and unsaved state stay current.
        if (
          state.history.present === prev.history.present &&
          state.documentTabs === prev.documentTabs &&
          state.savedProject === prev.savedProject &&
          state.documentFile === prev.documentFile &&
          state.activeDocumentId === prev.activeDocumentId
        ) return;
        if (recovering) return; // don't re-save the project we just recovered
        if (timer) clearTimeout(timer);
        timer = setTimeout(savePresent, deps.delayMs);
      });
      return () => {
        unsub();
        if (timer) clearTimeout(timer);
      };
    },

    /** Save a pending debounced change immediately (no-op when nothing is pending). For
     *  pagehide/unload: without this, closing or reloading within the debounce window drops
     *  the last edit. */
    flush(): void {
      if (timer === null) return;
      clearTimeout(timer);
      savePresent();
    },
  };
}

export type AutosaveController = ReturnType<typeof makeAutosaveController>;
