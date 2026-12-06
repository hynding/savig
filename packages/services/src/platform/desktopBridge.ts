// The contract of `window.savigDesktop`, the Electron preload bridge (apps/desktop/src/preload.ts).
// Types only and no imports, so the desktop main/preload can share it without pulling in the
// browser packages. Every call is a one-shot IPC round trip; the page never sees a raw path it
// did not get from a dialog the user answered.

export interface DesktopFileFilter {
  name: string;
  /** Extensions without the dot, e.g. ['savig']. */
  extensions: string[];
}

export interface DesktopSavedFile {
  name: string;
  path: string;
}

export interface DesktopOpenedFile extends DesktopSavedFile {
  bytes: Uint8Array;
}

export interface DesktopConfirmOptions {
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface SavigDesktopBridge {
  readonly platform: string;
  readonly versions: { readonly electron: string; readonly chrome: string };
  /** Native Save dialog, then writes `bytes` to the chosen path. null when cancelled. */
  saveFileAs(options: { suggestedName: string; filters: DesktopFileFilter[]; bytes: Uint8Array }): Promise<DesktopSavedFile | null>;
  /** Native Open dialog, then reads the chosen file. null when cancelled. */
  openFile(options: { filters: DesktopFileFilter[] }): Promise<DesktopOpenedFile | null>;
  /** Native modal confirm on the app window. */
  confirm(options: DesktopConfirmOptions): Promise<boolean>;
}
