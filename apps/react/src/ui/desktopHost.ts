// The desktop PlatformHost (spec 2026-12-06-desktop-app): the same calls as the web host, served
// by native dialogs through the Electron preload bridge `window.savigDesktop`. Installed once at
// startup by `installDesktopHost`; on the web the bridge is absent and nothing changes.
import { createAutosaveStore, setPlatformHost } from '@savig/services';
import type { DesktopFileFilter, PlatformHost, SavigDesktopBridge } from '@savig/services';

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
    async saveFile({ bytes, suggestedName, path }) {
      if (path) {
        try {
          return await bridge.saveFileTo({ path, bytes });
        } catch {
          // The file moved, became read-only, or isn't one this session may write: ask instead.
        }
      }
      return bridge.saveFileAs({ suggestedName, filters: saveFiltersFor(suggestedName), bytes });
    },
    openFile: ({ accept }) => bridge.openFile({ filters: openFiltersFor(accept) }),
    confirm: (message) => bridge.confirm({ message, confirmLabel: 'Continue', cancelLabel: 'Cancel' }),
    askToSaveChanges: (name) => bridge.askToSaveChanges({ name }),
    // Disk-backed recovery arrives in a later slice; IndexedDB works in Electron meanwhile.
    createAutosaveStore: () => createAutosaveStore(),
  };
}

/** Install the desktop host when running inside the desktop app. Returns true when it did. */
export function installDesktopHost(win: { savigDesktop?: SavigDesktopBridge } = window): boolean {
  if (!win.savigDesktop) return false;
  setPlatformHost(createDesktopHost(win.savigDesktop));
  return true;
}
