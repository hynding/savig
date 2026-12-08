// PlatformHost: the one seam between editor code and the platform it runs on (spec
// 2026-12-06-desktop-app §Architecture). Editor code asks the host to save, open or confirm and
// never checks which platform it is on. The web host is today's behaviour, unchanged; the desktop
// build installs its own host at startup with `setPlatformHost`.
import { createAutosaveStore } from '../persistence/autosave';
import type { AutosaveStore } from '../persistence/autosave';
import { openBytesFromDisk, saveBytesToDisk } from '../persistence/fileAccess';

/** `document` = a .savig project; `export` = any other file the user writes out. */
export type SavePurpose = 'document' | 'export';

export interface SaveFileRequest {
  bytes: Uint8Array;
  suggestedName: string;
  mimeType: string;
  purpose: SavePurpose;
}

export interface SavedFile {
  name: string;
  /** Absolute path where the platform knows it (desktop). */
  path?: string;
}

export interface OpenFileRequest {
  /** Extensions with the dot, e.g. ['.savig', '.svg']. */
  accept: string[];
}

export interface PickedFile extends SavedFile {
  bytes: Uint8Array;
}

export interface PlatformHost {
  readonly kind: 'web' | 'desktop';
  /** null when the user cancelled. */
  saveFile(request: SaveFileRequest): Promise<SavedFile | null>;
  /** null when the user cancelled. */
  openFile(request: OpenFileRequest): Promise<PickedFile | null>;
  confirm(message: string): Promise<boolean>;
  createAutosaveStore(): AutosaveStore;
}

export const webPlatformHost: PlatformHost = {
  kind: 'web',
  async saveFile({ bytes, suggestedName, mimeType }) {
    const saved = await saveBytesToDisk(bytes, suggestedName, mimeType);
    return saved ? { name: suggestedName } : null;
  },
  async openFile({ accept }) {
    return openBytesFromDisk(accept.join(','));
  },
  async confirm(message) {
    return window.confirm(message);
  },
  createAutosaveStore: () => createAutosaveStore(),
};

let current: PlatformHost = webPlatformHost;

export function platformHost(): PlatformHost {
  return current;
}

/** Install the host for this run (desktop startup), or restore the web host with no argument. */
export function setPlatformHost(host: PlatformHost = webPlatformHost): void {
  current = host;
}
