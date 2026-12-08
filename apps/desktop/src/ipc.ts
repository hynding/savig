// IPC handlers behind window.savigDesktop. Each one shows a native dialog and does its file work
// in the main process, so the page never names a path the user did not pick.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { isBytes, sanitizeConfirm, sanitizeFilters, sanitizeSuggestedName } from './validate';
import { isAllowedNavigation } from './protocol';
import { IPC } from './ipcChannels';


/** Largest file the page may write or read in one call (exports with video can be big). */
const MAX_BYTES = 2 * 1024 ** 3;

function senderWindow(event: IpcMainInvokeEvent, devUrl: string | undefined): BrowserWindow {
  // Only our own page may call in: reject anything served from elsewhere.
  if (!isAllowedNavigation(event.senderFrame?.url ?? '', devUrl)) throw new Error('IPC from an untrusted frame');
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) throw new Error('IPC without a window');
  return win;
}

let lastFolder: string | null = null;
const startFolder = (): string => lastFolder ?? app.getPath('documents');

export function registerIpc(devUrl: string | undefined): void {
  ipcMain.handle(IPC.saveFileAs, async (event, options: unknown) => {
    const win = senderWindow(event, devUrl);
    const o = (options ?? {}) as { suggestedName?: unknown; filters?: unknown; bytes?: unknown };
    if (!isBytes(o.bytes) || o.bytes.byteLength > MAX_BYTES) throw new Error('saveFileAs: bytes must be a Uint8Array');
    const result = await dialog.showSaveDialog(win, {
      defaultPath: path.join(startFolder(), sanitizeSuggestedName(o.suggestedName)),
      filters: sanitizeFilters(o.filters),
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return null;
    await writeFile(result.filePath, o.bytes);
    lastFolder = path.dirname(result.filePath);
    return { name: path.basename(result.filePath), path: result.filePath };
  });

  ipcMain.handle(IPC.openFile, async (event, options: unknown) => {
    const win = senderWindow(event, devUrl);
    const o = (options ?? {}) as { filters?: unknown };
    const result = await dialog.showOpenDialog(win, {
      defaultPath: startFolder(),
      filters: sanitizeFilters(o.filters),
      properties: ['openFile'],
    });
    const filePath = result.filePaths[0];
    if (result.canceled || !filePath) return null;
    const bytes = await readFile(filePath);
    if (bytes.byteLength > MAX_BYTES) throw new Error('File is too large to open');
    lastFolder = path.dirname(filePath);
    return { name: path.basename(filePath), path: filePath, bytes: new Uint8Array(bytes) };
  });

  ipcMain.handle(IPC.confirm, async (event, options: unknown) => {
    const win = senderWindow(event, devUrl);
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
}
