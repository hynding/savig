// PlatformHost: the one seam between editor code and the platform it runs on (spec
// 2026-12-06-desktop-app §Architecture). Editor code asks the host to save, open or confirm and
// never checks which platform it is on. The web host is today's behaviour, unchanged; the desktop
// build installs its own host at startup with `setPlatformHost`.
import { createAutosaveStore } from '../persistence/autosave';
import type { AutosaveStore } from '../persistence/autosave';
import { openBytesFromDisk, saveBytesToDisk } from '../persistence/fileAccess';
import type { H264Encoder } from '../export/videoArgs';

/** `document` = a .savig project; `export` = any other file the user writes out. */
export type SavePurpose = 'document' | 'export';

export interface SaveFileRequest {
  bytes: Uint8Array;
  suggestedName: string;
  mimeType: string;
  purpose: SavePurpose;
  /** Write straight to this file without asking (Save in place). Hosts that can't (the web)
   *  ignore it and ask as usual. */
  path?: string;
  /** With `path`: before overwriting it, copy the existing file to this name in the same folder,
   *  unless that name exists already (the one-time backup after a format upgrade). A bare
   *  `*.savig` file name; hosts that can't (the web) ignore it. */
  backupAs?: string;
}

export interface SavedFile {
  name: string;
  /** Absolute path where the platform knows it (desktop). */
  path?: string;
  /** Set when `backupAs` made a copy: its absolute path. */
  backupPath?: string;
}

export interface OpenFileRequest {
  /** Extensions with the dot, e.g. ['.savig', '.svg']. */
  accept: string[];
}

export interface PickedFile extends SavedFile {
  bytes: Uint8Array;
}

/** One video-export run's ffmpeg: a private working folder plus `exec` over the argv that
 *  `export/videoArgs.ts` builds. ffmpeg.wasm in the browser; a native ffmpeg on desktop. */
export interface FfmpegSession {
  writeFile(name: string, data: Uint8Array): Promise<void>;
  /** onProgress receives ffmpeg's 0..1 ratio for THIS exec. */
  exec(args: string[], onProgress?: (p: number) => void): Promise<void>;
  readFile(name: string): Promise<Uint8Array>;
  deleteFile(name: string): Promise<void>;
  /** Kills a running exec and frees the session. Safe to call more than once. */
  terminate(): void;
  /** The H.264 encoder this ffmpeg drives for MP4. Absent = libx264. */
  readonly h264Encoder?: H264Encoder;
  /** A native ffmpeg (desktop): multithreaded, no wasm limits, WebM segments safely. */
  readonly native?: boolean;
}

/** What the platform's native video encoder offers, for the export dialog. */
export interface NativeVideoEncoder {
  /** Shown in the dialog, e.g. "H.264 (VideoToolbox)". */
  h264Label: string;
  /** Whether it can write WebM (VP9 + Opus). */
  webm: boolean;
  /** Whether it can write QuickTime ProRes (roadmap 20). Absent = no. */
  mov?: boolean;
}

export interface PlatformHost {
  readonly kind: 'web' | 'desktop';
  /** null when the user cancelled. */
  saveFile(request: SaveFileRequest): Promise<SavedFile | null>;
  /** null when the user cancelled. */
  openFile(request: OpenFileRequest): Promise<PickedFile | null>;
  confirm(message: string): Promise<boolean>;
  /** Hosts with real documents (desktop) ask Save / Don't Save / Cancel before unsaved changes
   *  are discarded. Absent on the web, which keeps its simple confirm. */
  askToSaveChanges?(documentName: string): Promise<'save' | 'discard' | 'cancel'>;
  /** Hosts that write real files (desktop) can show one in the file manager; `label` names the
   *  action ("Show in Finder"). */
  revealFile?: { label: string; reveal(path: string): void };
  createAutosaveStore(): AutosaveStore;
  /** Hosts with a real file system (desktop) save many files as a new folder the user places;
   *  `name` / `path` are the folder's. null when cancelled. Absent on the web (zip instead). */
  saveFolder?(request: { folderName: string; files: Array<{ name: string; bytes: Uint8Array }> }): Promise<SavedFile | null>;
  /** A native video encoder (desktop), or null when none is available and video export should
   *  use the in-browser one. Absent on the web. */
  createFfmpeg?(): Promise<FfmpegSession | null>;
  /** The native video encoder, or null when export uses the in-browser one. */
  nativeVideoEncoder?(): Promise<NativeVideoEncoder | null>;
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
