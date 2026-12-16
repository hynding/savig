// IPC handlers behind window.savigDesktop and the document lifecycle of the window: native
// dialogs, Save in place, files the OS hands the app, recent files and the close prompt. File
// work happens here, so the page never names a path the user did not pick or open.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { isBytes, sanitizeBackupName, sanitizeConfirm, sanitizeFilters, sanitizeFolderFiles, sanitizeSuggestedName } from './validate';
import { isAllowedNavigation } from './protocol';
import { IPC } from './ipcChannels';
import { addRecent, GrantedPaths, parseRecent, removeRecent } from './documents';
import { sanitizeSections } from './menu';
import { recoveryStore } from './recovery';
import { FfmpegJobs, probeFfmpeg, resolveFfmpegPath } from './ffmpeg';
import type { DesktopMenuSection } from '../../../packages/services/src/platform/desktopBridge';

/** Largest file the page may write or read in one call (exports with video can be big). */
const MAX_BYTES = 2 * 1024 ** 3;

interface OpenedFile {
  name: string;
  path: string;
  bytes: Uint8Array;
}

export interface DocumentHost {
  /** Open a file the OS or a menu handed the app (double-click, Open With, Open Recent). */
  openPath(filePath: string): Promise<void>;
  recentFiles(): string[];
  clearRecentFiles(): void;
  /** Called by main.ts for every window it creates. */
  attachWindow(win: BrowserWindow): void;
  /** Fires when the recent list changes (the menu rebuilds). */
  onRecentChanged(listener: () => void): void;
  /** Fires when the page publishes its menus (already sanitized). */
  onMenu(listener: (sections: DesktopMenuSection[]) => void): void;
}

export function registerIpc(devUrl: string | undefined): DocumentHost {
  const granted = new GrantedPaths();
  const recentFile = path.join(app.getPath('userData'), 'recent-files.json');
  let recent = loadRecent();
  const recentListeners: Array<() => void> = [];
  const menuListeners: Array<(sections: DesktopMenuSection[]) => void> = [];
  // Remembered folders, kept apart for projects and exports, persisted between launches.
  const foldersFile = path.join(app.getPath('userData'), 'folders.json');
  const folders: { document?: string; export?: string } = (() => {
    try {
      const v = JSON.parse(readFileSync(foldersFile, 'utf8')) as Record<string, unknown>;
      const ok = (x: unknown) => (typeof x === 'string' && path.isAbsolute(x) ? x : undefined);
      return { document: ok(v.document), export: ok(v.export) };
    } catch {
      return {};
    }
  })();
  const recovery = recoveryStore(path.join(app.getPath('userData'), 'recovery'));
  // Per-window document state, reported by the page.
  const dirty = new WeakMap<BrowserWindow, boolean>();
  const allowClose = new WeakSet<BrowserWindow>();
  // A close that was part of a quit: once the page confirms, the quit carries on.
  const quitAfterClose = new WeakSet<BrowserWindow>();
  // Files handed over before the page was ready to take them.
  let pending: OpenedFile | null = null;
  let pageReady = false;
  let quitting = false;

  function loadRecent(): string[] {
    try {
      return parseRecent(readFileSync(recentFile, 'utf8'));
    } catch {
      return [];
    }
  }
  function storeRecent(next: string[]): void {
    recent = next;
    try {
      writeFileSync(recentFile, JSON.stringify(recent));
    } catch {
      /* best effort */
    }
    recentListeners.forEach((l) => l());
  }
  function remember(filePath: string, purpose: 'document' | 'export' = /\.savig$/i.test(filePath) ? 'document' : 'export'): void {
    granted.grant(filePath);
    folders[purpose] = path.dirname(filePath);
    try {
      writeFileSync(foldersFile, JSON.stringify(folders));
    } catch {
      /* best effort */
    }
    if (purpose === 'document') {
      storeRecent(addRecent(recent, filePath));
      app.addRecentDocument(filePath);
    }
  }
  const startFolder = (purpose: 'document' | 'export' = 'document'): string =>
    folders[purpose] ?? folders.document ?? app.getPath('documents');

  function senderWindow(event: IpcMainInvokeEvent | IpcMainEvent): BrowserWindow {
    // Only our own page may call in: reject anything served from elsewhere.
    if (!isAllowedNavigation(event.senderFrame?.url ?? '', devUrl)) throw new Error('IPC from an untrusted frame');
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) throw new Error('IPC without a window');
    return win;
  }

  ipcMain.handle(IPC.saveFileAs, async (event, options: unknown) => {
    const win = senderWindow(event);
    const o = (options ?? {}) as { suggestedName?: unknown; filters?: unknown; bytes?: unknown; purpose?: unknown };
    if (!isBytes(o.bytes) || o.bytes.byteLength > MAX_BYTES) throw new Error('saveFileAs: bytes must be a Uint8Array');
    const purpose = o.purpose === 'export' ? 'export' : 'document';
    const result = await dialog.showSaveDialog(win, {
      defaultPath: path.join(startFolder(purpose), sanitizeSuggestedName(o.suggestedName)),
      filters: sanitizeFilters(o.filters),
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return null;
    await writeFile(result.filePath, o.bytes);
    remember(result.filePath, purpose);
    return { name: path.basename(result.filePath), path: result.filePath };
  });

  ipcMain.handle(IPC.saveFilesToFolder, async (event, options: unknown) => {
    const win = senderWindow(event);
    const o = (options ?? {}) as { folderName?: unknown; files?: unknown };
    const files = sanitizeFolderFiles(o.files, MAX_BYTES);
    const folderName = sanitizeSuggestedName(o.folderName);
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose where to save the folder',
      buttonLabel: 'Save Here',
      defaultPath: startFolder('export'),
      properties: ['openDirectory', 'createDirectory'],
    });
    const parent = result.filePaths?.[0];
    if (result.canceled || !parent) return null;
    // A new folder every time: "name", then "name 2", "name 3"…
    let dir = path.join(parent, folderName);
    for (let n = 2; ; n++) {
      try {
        await mkdir(dir);
        break;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || n > 999) throw err;
        dir = path.join(parent, `${folderName} ${n}`);
      }
    }
    for (const f of files) await writeFile(path.join(dir, f.name), f.bytes, { flag: 'wx' });
    remember(dir, 'export'); // grants the folder (Show in Finder) and remembers its parent
    return { name: path.basename(dir), path: dir };
  });

  ipcMain.handle(IPC.saveFileTo, async (event, options: unknown) => {
    senderWindow(event);
    const o = (options ?? {}) as { path?: unknown; bytes?: unknown; backupAs?: unknown };
    if (typeof o.path !== 'string' || !granted.has(o.path)) throw new Error('saveFileTo: not a file this session opened or saved');
    if (!isBytes(o.bytes) || o.bytes.byteLength > MAX_BYTES) throw new Error('saveFileTo: bytes must be a Uint8Array');
    // One-time copy of the file as it was (a format upgrade): never overwrites an existing backup.
    const backupName = sanitizeBackupName(o.backupAs);
    let backupPath: string | undefined;
    if (backupName) {
      const target = path.join(path.dirname(o.path), backupName);
      if (target !== o.path) {
        try {
          await copyFile(o.path, target, fsConstants.COPYFILE_EXCL);
          backupPath = target;
        } catch {
          // Already there, or the original is gone: save anyway.
        }
      }
    }
    await writeFile(o.path, o.bytes);
    remember(o.path);
    return { name: path.basename(o.path), path: o.path, ...(backupPath ? { backupPath } : {}) };
  });

  ipcMain.handle(IPC.openFile, async (event, options: unknown) => {
    const win = senderWindow(event);
    const o = (options ?? {}) as { filters?: unknown };
    const result = await dialog.showOpenDialog(win, {
      defaultPath: startFolder(),
      filters: sanitizeFilters(o.filters),
      properties: ['openFile'],
    });
    const filePath = result.filePaths[0];
    if (result.canceled || !filePath) return null;
    return readOpened(filePath);
  });

  ipcMain.handle(IPC.confirm, async (event, options: unknown) => {
    const win = senderWindow(event);
    const o = sanitizeConfirm(options);
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: o.message,
      detail: o.detail || undefined,
      buttons: [o.confirmLabel, o.cancelLabel],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  });

  ipcMain.handle(IPC.askToSaveChanges, async (event, options: unknown) => {
    const win = senderWindow(event);
    const raw = (options as { name?: unknown } | null)?.name;
    const name = typeof raw === 'string' && raw.trim() ? raw.slice(0, 200) : 'Untitled';
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: `Do you want to save the changes you made to “${name}”?`,
      detail: "Your changes will be lost if you don't save them.",
      buttons: ['Save', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    return response === 0 ? 'save' : response === 1 ? 'discard' : 'cancel';
  });

  ipcMain.handle(IPC.takePendingOpen, (event) => {
    senderWindow(event);
    pageReady = true;
    const file = pending;
    pending = null;
    return file;
  });

  ipcMain.on(IPC.setDocumentState, (event, state: unknown) => {
    let win: BrowserWindow;
    try {
      win = senderWindow(event);
    } catch {
      return;
    }
    const s = (state ?? {}) as { dirty?: unknown; path?: unknown };
    const isDirty = s.dirty === true;
    dirty.set(win, isDirty);
    if (process.platform === 'darwin') {
      win.setDocumentEdited(isDirty);
      win.setRepresentedFilename(typeof s.path === 'string' && granted.has(s.path) ? s.path : '');
    }
  });

  ipcMain.on(IPC.closeConfirmed, (event) => {
    let win: BrowserWindow;
    try {
      win = senderWindow(event);
    } catch {
      return;
    }
    allowClose.add(win);
    const resumeQuit = quitAfterClose.has(win);
    quitAfterClose.delete(win);
    win.close();
    if (resumeQuit) app.quit();
  });

  ipcMain.handle(IPC.writeRecovery, async (event, draft: unknown) => {
    senderWindow(event);
    const d = (draft ?? {}) as { bytes?: unknown; file?: { name?: unknown; path?: unknown }; dirty?: unknown; docs?: unknown };
    if (!isBytes(d.bytes) || d.bytes.byteLength > MAX_BYTES) throw new Error('writeRecovery: bytes must be a Uint8Array');
    // Only remember a file this session really opened or saved.
    const grantedFile = (f: { path?: unknown } | null | undefined) =>
      f && typeof f.path === 'string' && granted.has(f.path) ? { name: path.basename(f.path), path: f.path } : undefined;
    const file = grantedFile(d.file);
    // Every tab's file and unsaved state (roadmap 19), each checked the same way.
    const docs = Array.isArray(d.docs)
      ? d.docs.slice(0, 50).map((x) => {
          const o = (x ?? {}) as { file?: { path?: unknown }; dirty?: unknown };
          const f = grantedFile(o.file);
          return { ...(f ? { file: f } : {}), dirty: o.dirty !== false };
        })
      : undefined;
    await recovery.write(d.bytes, { ...(file ? { file } : {}), dirty: d.dirty !== false, ...(docs ? { docs } : {}) });
  });

  ipcMain.handle(IPC.readRecovery, async (event) => {
    senderWindow(event);
    const draft = await recovery.read();
    if (!draft) return null;
    // The draft's file was granted in the session that wrote it; Save may write back to it.
    if (draft.meta.file) granted.grant(draft.meta.file.path);
    for (const d of draft.meta.docs ?? []) if (d.file) granted.grant(d.file.path);
    return { bytes: draft.bytes, ...(draft.meta.file ? { file: draft.meta.file } : {}), dirty: draft.meta.dirty, ...(draft.meta.docs ? { docs: draft.meta.docs } : {}) };
  });

  ipcMain.on(IPC.revealFile, (event, filePath: unknown) => {
    try {
      senderWindow(event);
    } catch {
      return;
    }
    if (typeof filePath === 'string' && granted.has(filePath)) shell.showItemInFolder(filePath);
  });

  ipcMain.on(IPC.setMenu, (event, sections: unknown) => {
    try {
      senderWindow(event);
    } catch {
      return;
    }
    const clean = sanitizeSections(sections);
    menuListeners.forEach((l) => l(clean));
  });

  // Native video encoding (slice 8): the ffmpeg is found once and probed on first use.
  const ffmpegPath = resolveFfmpegPath(process.resourcesPath ?? '');
  let ffmpegInfo: ReturnType<typeof probeFfmpeg> | null = null;
  const jobs = new FfmpegJobs(() => ffmpegPath);
  ipcMain.handle(IPC.ffmpegInfo, (event) => {
    senderWindow(event);
    ffmpegInfo ??= probeFfmpeg(ffmpegPath);
    return ffmpegInfo;
  });
  ipcMain.handle(IPC.ffmpegOpen, (event) => {
    senderWindow(event);
    return jobs.open(event.sender.id);
  });
  ipcMain.handle(IPC.ffmpegWrite, (event, job: unknown, name: unknown, bytes: unknown) => {
    senderWindow(event);
    if (!isBytes(bytes)) throw new Error('ffmpeg: bytes must be a Uint8Array');
    return jobs.write(event.sender.id, job, name, bytes);
  });
  ipcMain.handle(IPC.ffmpegExec, (event, job: unknown, args: unknown) => {
    senderWindow(event);
    const sender = event.sender;
    return jobs.exec(sender.id, job, args, (frame) => {
      if (!sender.isDestroyed()) sender.send(IPC.ffmpegProgress, job, frame);
    });
  });
  ipcMain.handle(IPC.ffmpegRead, (event, job: unknown, name: unknown) => {
    senderWindow(event);
    return jobs.read(event.sender.id, job, name);
  });
  ipcMain.handle(IPC.ffmpegRemove, (event, job: unknown, name: unknown) => {
    senderWindow(event);
    return jobs.remove(event.sender.id, job, name);
  });
  ipcMain.handle(IPC.ffmpegClose, (event, job: unknown) => {
    senderWindow(event);
    return jobs.close(event.sender.id, job);
  });
  app.on('will-quit', () => {
    void jobs.closeAll();
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  async function readOpened(filePath: string): Promise<OpenedFile> {
    const bytes = await readFile(filePath);
    if (bytes.byteLength > MAX_BYTES) throw new Error('File is too large to open');
    remember(filePath);
    return { name: path.basename(filePath), path: filePath, bytes: new Uint8Array(bytes) };
  }

  return {
    async openPath(filePath) {
      let file: OpenedFile;
      try {
        file = await readOpened(filePath);
      } catch (err) {
        storeRecent(removeRecent(recent, filePath));
        dialog.showErrorBox('Could not open the file', `${filePath}\n\n${(err as Error).message}`);
        return;
      }
      const win = BrowserWindow.getAllWindows()[0];
      if (!win || !pageReady) {
        pending = file;
        return;
      }
      if (win.isMinimized()) win.restore();
      win.focus();
      win.webContents.send(IPC.fileOpened, file);
    },
    recentFiles: () => [...recent],
    clearRecentFiles() {
      storeRecent([]);
      app.clearRecentDocuments();
    },
    attachWindow(win) {
      win.on('close', (event) => {
        if (allowClose.has(win) || !dirty.get(win)) return;
        // Unsaved changes: the page asks Save / Don't Save / Cancel, then calls closeConfirmed.
        // Electron cancels a quit whose window close is prevented, so remember to resume it.
        event.preventDefault();
        if (quitting) quitAfterClose.add(win);
        quitting = false;
        win.webContents.send(IPC.closeRequested);
      });
      const contentsId = win.webContents.id;
      win.webContents.on('did-start-loading', () => {
        pageReady = false;
        dirty.set(win, false);
        void jobs.closeOwner(contentsId);
      });
      win.on('closed', () => {
        void jobs.closeOwner(contentsId);
      });
    },
    onRecentChanged(listener) {
      recentListeners.push(listener);
    },
    onMenu(listener) {
      menuListeners.push(listener);
    },
  };
}
