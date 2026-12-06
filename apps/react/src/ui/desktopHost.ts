// The desktop PlatformHost (spec 2026-12-06-desktop-app): the same calls as the web host, served
// by native dialogs through the Electron preload bridge `window.savigDesktop`. Installed once at
// startup by `installDesktopHost`; on the web the bridge is absent and nothing changes.
import { setPlatformHost } from '@savig/services';
import type { AutosaveStore, DesktopFileFilter, PlatformHost, SavigDesktopBridge } from '@savig/services';
import { selectDocumentDirty } from '@savig/editor-state';
import { useEditor } from './store/store';

const FILTERS: Record<string, DesktopFileFilter> = {
  savig: { name: 'Savig project', extensions: ['savig'] },
  svg: { name: 'SVG image', extensions: ['svg'] },
  zip: { name: 'Web bundle (zip)', extensions: ['zip'] },
  json: { name: 'JSON', extensions: ['json'] },
  gif: { name: 'GIF animation', extensions: ['gif'] },
  png: { name: 'PNG image', extensions: ['png'] },
  mp4: { name: 'MP4 video', extensions: ['mp4'] },
  webm: { name: 'WebM video', extensions: ['webm'] },
};

const extOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';

/** Save-dialog filters for a suggested file name: its own type first, then All Files. */
export function saveFiltersFor(suggestedName: string): DesktopFileFilter[] {
  const ext = extOf(suggestedName);
  const own = FILTERS[ext] ?? (ext ? { name: ext.toUpperCase(), extensions: [ext] } : null);
  return [...(own ? [own] : []), { name: 'All Files', extensions: ['*'] }];
}

/** Open-dialog filters for an accept list like ['.savig', '.svg']: one combined entry first. */
export function openFiltersFor(accept: string[]): DesktopFileFilter[] {
  const exts = accept.map((a) => a.replace(/^\./, '').toLowerCase()).filter((e) => /^[a-z0-9]+$/.test(e));
  if (exts.length === 0) return [{ name: 'All Files', extensions: ['*'] }];
  const combined: DesktopFileFilter = {
    name: exts.length === 1 ? (FILTERS[exts[0]]?.name ?? exts[0].toUpperCase()) : 'Supported files',
    extensions: exts,
  };
  return [combined, ...(exts.length > 1 ? exts.map((e) => FILTERS[e] ?? { name: e.toUpperCase(), extensions: [e] }) : [])];
}

export function createDesktopHost(bridge: SavigDesktopBridge): PlatformHost {
  return {
    kind: 'desktop',
    async saveFile({ bytes, suggestedName, path, purpose }) {
      if (path) {
        try {
          return await bridge.saveFileTo({ path, bytes });
        } catch {
          // The file moved, became read-only, or isn't one this session may write: ask instead.
        }
      }
      return bridge.saveFileAs({ suggestedName, filters: saveFiltersFor(suggestedName), bytes, purpose });
    },
    openFile: ({ accept }) => bridge.openFile({ filters: openFiltersFor(accept) }),
    confirm: (message) => bridge.confirm({ message, confirmLabel: 'Continue', cancelLabel: 'Cancel' }),
    askToSaveChanges: (name) => bridge.askToSaveChanges({ name }),
    revealFile: {
      label: bridge.platform === 'darwin' ? 'Show in Finder' : bridge.platform === 'win32' ? 'Show in Explorer' : 'Show in Folder',
      reveal: (path) => bridge.revealFile(path),
    },
    createAutosaveStore: () => createDiskAutosave(bridge),
  };
}

/** Crash recovery on disk (Roadmap 14 slice 6): the draft is written with the document's file
 *  and unsaved state, so after a crash the document comes back attached to its file — still
 *  marked unsaved if it was, clean (and simply reopened) if it wasn't. */
export function createDiskAutosave(bridge: SavigDesktopBridge): AutosaveStore {
  let recoveredMeta: { file?: { name: string; path: string }; dirty: boolean } | null = null;
  return {
    async save(bytes) {
      const s = useEditor.getState();
      const file = s.documentFile?.path ? { name: s.documentFile.name, path: s.documentFile.path } : undefined;
      try {
        await bridge.writeRecovery({ bytes, ...(file ? { file } : {}), dirty: selectDocumentDirty(s) });
      } catch {
        /* best effort, like the web store */
      }
    },
    async load() {
      try {
        const draft = await bridge.readRecovery();
        if (!draft) return null;
        recoveredMeta = { ...(draft.file ? { file: draft.file } : {}), dirty: draft.dirty };
        return draft.bytes;
      } catch {
        return null;
      }
    },
    async clear() {
      /* the next save replaces the draft */
    },
    recovered() {
      const meta = recoveredMeta;
      recoveredMeta = null;
      if (!meta?.file) return;
      const s = useEditor.getState();
      if (meta.dirty) s.setDocumentFile(meta.file);
      else s.markDocumentSaved(meta.file);
    },
  };
}

/** Install the desktop host when running inside the desktop app. Returns true when it did. */
export function installDesktopHost(win: { savigDesktop?: SavigDesktopBridge } = window): boolean {
  if (!win.savigDesktop) return false;
  setPlatformHost(createDesktopHost(win.savigDesktop));
  return true;
}
