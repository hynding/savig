// The desktop PlatformHost (spec 2026-12-06-desktop-app): the same calls as the web host, served
// by native dialogs through the Electron preload bridge `window.savigDesktop`. Installed once at
// startup by `installDesktopHost`; on the web the bridge is absent and nothing changes.
import { setPlatformHost } from '@savig/services';
import type { AutosaveStore, DesktopFfmpegInfo, DesktopFileFilter, FfmpegSession, PlatformHost, SavigDesktopBridge } from '@savig/services';
import { selectDocumentDirty, type DocumentFile } from '@savig/editor-state';
import { useEditor } from './store/store';

const FILTERS: Record<string, DesktopFileFilter> = {
  savig: { name: 'Savig project', extensions: ['savig'] },
  svg: { name: 'SVG image', extensions: ['svg'] },
  zip: { name: 'Web bundle (zip)', extensions: ['zip'] },
  json: { name: 'JSON', extensions: ['json'] },
  lottie: { name: 'dotLottie animation', extensions: ['lottie'] },
  gif: { name: 'GIF animation', extensions: ['gif'] },
  png: { name: 'PNG image', extensions: ['png'] },
  webp: { name: 'WebP image', extensions: ['webp'] },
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

const ENCODER_LABEL: Record<NonNullable<DesktopFfmpegInfo['h264']>, string> = {
  libx264: 'x264',
  h264_videotoolbox: 'VideoToolbox',
  h264_mf: 'Media Foundation',
  libopenh264: 'OpenH264',
};

export function createDesktopHost(bridge: SavigDesktopBridge): PlatformHost {
  let info: Promise<DesktopFfmpegInfo> | null = null;
  const ffmpegInfo = () =>
    (info ??= bridge.ffmpeg.info().catch(() => ({ available: false, h264: null, vp9: false, aac: false, opus: false })));
  return {
    kind: 'desktop',
    async saveFile({ bytes, suggestedName, path, purpose, backupAs }) {
      if (path) {
        try {
          return await bridge.saveFileTo({ path, bytes, ...(backupAs ? { backupAs } : {}) });
        } catch {
          // The file moved, became read-only, or isn't one this session may write: ask instead.
        }
      }
      return bridge.saveFileAs({ suggestedName, filters: saveFiltersFor(suggestedName), bytes, purpose });
    },
    openFile: ({ accept }) => bridge.openFile({ filters: openFiltersFor(accept) }),
    confirm: (message) => bridge.confirm({ message, confirmLabel: 'Continue', cancelLabel: 'Cancel' }),
    askToSaveChanges: (name) => bridge.askToSaveChanges({ name }),
    saveFolder: ({ folderName, files }) => bridge.saveFilesToFolder({ folderName, files }),
    revealFile: {
      label: bridge.platform === 'darwin' ? 'Show in Finder' : bridge.platform === 'win32' ? 'Show in Explorer' : 'Show in Folder',
      reveal: (path) => bridge.revealFile(path),
    },
    createAutosaveStore: () => createDiskAutosave(bridge),
    async createFfmpeg() {
      const i = await ffmpegInfo();
      // MP4 needs an H.264 encoder and AAC; without them the in-browser encoder takes over.
      if (!i.available || !i.h264 || !i.aac) return null;
      return createNativeFfmpeg(bridge, i.h264);
    },
    async nativeVideoEncoder() {
      const i = await ffmpegInfo();
      if (!i.available || !i.h264 || !i.aac) return null;
      return { h264Label: `H.264 (${ENCODER_LABEL[i.h264]})`, webm: i.vp9 && i.opus, mov: i.prores === true };
    },
  };
}

/** A video-export session on the app's native ffmpeg (Roadmap 14 slice 8). */
export async function createNativeFfmpeg(bridge: SavigDesktopBridge, h264Encoder: NonNullable<DesktopFfmpegInfo['h264']>): Promise<FfmpegSession> {
  const job = await bridge.ffmpeg.open();
  let closed = false;
  return {
    h264Encoder,
    native: true,
    writeFile: (name, data) => bridge.ffmpeg.write(job, name, data),
    async exec(args, onProgress) {
      // ffmpeg reports frames; the argv says how many this exec encodes (absent for a concat).
      const at = args.indexOf('-frames:v');
      const total = at >= 0 ? Number(args[at + 1]) : 0;
      const off = onProgress && total > 0
        ? bridge.ffmpeg.onProgress((id, frame) => {
            if (id === job) onProgress(Math.min(1, frame / total));
          })
        : null;
      try {
        await bridge.ffmpeg.exec(job, args);
      } finally {
        off?.();
      }
    },
    readFile: (name) => bridge.ffmpeg.read(job, name),
    deleteFile: (name) => bridge.ffmpeg.remove(job, name),
    terminate() {
      if (closed) return;
      closed = true;
      void bridge.ffmpeg.close(job).catch(() => undefined);
    },
  };
}

/** Crash recovery on disk (Roadmap 14 slice 6): the draft is written with the document's file
 *  and unsaved state, so after a crash the document comes back attached to its file — still
 *  marked unsaved if it was, clean (and simply reopened) if it wasn't. */
export function createDiskAutosave(bridge: SavigDesktopBridge): AutosaveStore {
  type Meta = { file?: { name: string; path: string }; dirty: boolean };
  let recoveredMeta: (Meta & { docs?: Meta[] }) | null = null;
  const fileOf = (f: DocumentFile | null | undefined) => (f?.path ? { name: f.name, path: f.path } : undefined);
  const apply = (meta: Meta | undefined) => {
    if (!meta?.file) return;
    const s = useEditor.getState();
    if (meta.dirty) s.setDocumentFile(meta.file);
    else s.markDocumentSaved(meta.file);
  };
  return {
    async save(bytes) {
      const s = useEditor.getState();
      const file = fileOf(s.documentFile);
      // Every tab's file and unsaved state, in tab order (roadmap 19), matching the session the
      // bytes hold when more than one document is open.
      const docs = s.documentTabs.length > 1
        ? s.documentTabs.map((t): Meta => {
            if (!t.snapshot) return { ...(file ? { file } : {}), dirty: selectDocumentDirty(s) };
            const f = fileOf(t.snapshot.documentFile);
            return { ...(f ? { file: f } : {}), dirty: t.snapshot.history.present !== t.snapshot.savedProject };
          })
        : undefined;
      try {
        await bridge.writeRecovery({ bytes, ...(file ? { file } : {}), dirty: selectDocumentDirty(s), ...(docs ? { docs } : {}) });
      } catch {
        /* best effort, like the web store */
      }
    },
    async load() {
      try {
        const draft = await bridge.readRecovery();
        if (!draft) return null;
        recoveredMeta = { ...(draft.file ? { file: draft.file } : {}), dirty: draft.dirty, ...(draft.docs ? { docs: draft.docs } : {}) };
        return draft.bytes;
      } catch {
        return null;
      }
    },
    async clear() {
      /* the next save replaces the draft */
    },
    recoveredDocument(index) {
      // A session of tabs: each document gets its own file back while it is the active one.
      if (recoveredMeta?.docs) apply(recoveredMeta.docs[index]);
    },
    recovered() {
      const meta = recoveredMeta;
      recoveredMeta = null;
      if (!meta || meta.docs) return;
      apply(meta);
    },
  };
}

/** Install the desktop host when running inside the desktop app. Returns true when it did. */
export function installDesktopHost(win: { savigDesktop?: SavigDesktopBridge } = window): boolean {
  if (!win.savigDesktop) return false;
  setPlatformHost(createDesktopHost(win.savigDesktop));
  return true;
}
