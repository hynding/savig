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
  /** saveFileTo with `backupAs`: where the copy of the old file went, when one was made. */
  backupPath?: string;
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

export type SaveChangesAnswer = 'save' | 'discard' | 'cancel';

export interface DesktopDocumentState {
  dirty: boolean;
  /** Path of the open document, when it has one (macOS shows it in the title bar). */
  path?: string;
}

/** The native menu bar as plain data (built by ui-core's nativeMenuVM). */
export interface DesktopMenuItem {
  id: string;
  label: string;
  accelerator?: string;
  enabled: boolean;
}
export interface DesktopMenuSection {
  title: string;
  items: Array<DesktopMenuItem | null>;
}

/** The crash-recovery draft kept on disk by the desktop app. */
export interface DesktopRecoveryDraft {
  bytes: Uint8Array;
  /** The file the draft belongs to, if it had one. */
  file?: DesktopSavedFile;
  /** Whether the draft had unsaved changes when it was written. */
  dirty: boolean;
  /** Every open document's file and unsaved state, in tab order (roadmap 19): the draft holds a
   *  session of tabs, so each one gets its file link back. Absent = one document, as above. */
  docs?: Array<{ file?: DesktopSavedFile; dirty: boolean }>;
}

/** The native ffmpeg the desktop app found (bundled, SAVIG_FFMPEG_PATH, or on PATH). */
export interface DesktopFfmpegInfo {
  available: boolean;
  /** Best H.264 encoder it offers (same names as videoArgs' H264Encoder), or null. */
  h264: 'libx264' | 'h264_videotoolbox' | 'h264_mf' | 'libopenh264' | null;
  vp9: boolean;
  aac: boolean;
  opus: boolean;
  /** ProRes (prores_ks) for MOV export (roadmap 20). Absent from older apps = false. */
  prores?: boolean;
  version?: string;
}

/** Native video encoding: one job = one private temp folder in main. File names are bare names
 *  inside it; `exec` takes the argv videoArgs builds and main checks it. */
export interface DesktopFfmpegBridge {
  info(): Promise<DesktopFfmpegInfo>;
  open(): Promise<string>;
  write(job: string, name: string, bytes: Uint8Array): Promise<void>;
  exec(job: string, args: string[]): Promise<void>;
  read(job: string, name: string): Promise<Uint8Array>;
  remove(job: string, name: string): Promise<void>;
  /** Stops a running encode and deletes the job's folder. */
  close(job: string): Promise<void>;
  /** Frames encoded so far by a running exec. Returns an unsubscribe. */
  onProgress(listener: (job: string, frame: number) => void): () => void;
}

export interface SavigDesktopBridge {
  readonly platform: string;
  readonly versions: { readonly electron: string; readonly chrome: string };
  /** Native Save dialog, then writes `bytes` to the chosen path. null when cancelled. `purpose`
   *  keeps separate remembered folders for projects and exports. */
  saveFileAs(options: { suggestedName: string; filters: DesktopFileFilter[]; bytes: Uint8Array; purpose?: 'document' | 'export' }): Promise<DesktopSavedFile | null>;
  /** Native folder picker, then makes a new folder `folderName` in it (a numbered name when one
   *  exists) and writes `files` (bare names) there. null when cancelled. */
  saveFilesToFolder(options: { folderName: string; files: Array<{ name: string; bytes: Uint8Array }> }): Promise<DesktopSavedFile | null>;
  /** Native Open dialog, then reads the chosen file. null when cancelled. */
  openFile(options: { filters: DesktopFileFilter[] }): Promise<DesktopOpenedFile | null>;
  /** Native modal confirm on the app window. */
  confirm(options: DesktopConfirmOptions): Promise<boolean>;
  /** Writes to a path the user already chose this session (Save in place). Rejects any other path. */
  saveFileTo(options: { path: string; bytes: Uint8Array; backupAs?: string }): Promise<DesktopSavedFile>;
  /** Native "Do you want to save the changes to <name>?" with Save / Don't Save / Cancel. */
  askToSaveChanges(options: { name: string }): Promise<SaveChangesAnswer>;
  /** Tells the window whether the document has unsaved changes (close prompt, macOS dot). */
  setDocumentState(state: DesktopDocumentState): void;
  /** A file the app was launched with (double-click, Open With), once. */
  takePendingOpen(): Promise<DesktopOpenedFile | null>;
  /** Files opened while the app runs (double-click, recent files). Returns an unsubscribe. */
  onOpenFile(listener: (file: DesktopOpenedFile) => void): () => void;
  /** The user asked to close the window while the document has unsaved changes. The page asks
   *  what to do and calls `closeConfirmed()` to let the close go ahead. Returns an unsubscribe. */
  onCloseRequested(listener: () => void): () => void;
  closeConfirmed(): void;
  /** Replaces the app's menus (between the macOS app menu and Window / Help). */
  setMenu(sections: DesktopMenuSection[]): void;
  /** A menu item was chosen: run the command with this id. Returns an unsubscribe. */
  onMenuCommand(listener: (id: string) => void): () => void;
  /** Writes the crash-recovery draft to the app's data folder (atomic). */
  writeRecovery(draft: DesktopRecoveryDraft): Promise<void>;
  /** The last recovery draft, or null. */
  readRecovery(): Promise<DesktopRecoveryDraft | null>;
  /** Shows a file this session wrote in Finder / Explorer. */
  revealFile(path: string): void;
  /** Native ffmpeg for video export. */
  ffmpeg: DesktopFfmpegBridge;
  /** Live agent bridge (roadmap 15 slice 8): main forwards each agent request (op + payload) to
   *  `handler`, whose result (or thrown error) goes back to the agent. Returns an unsubscribe. */
  onAgentRequest(handler: (op: string, payload: unknown) => Promise<unknown>): () => void;
}
