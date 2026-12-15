// The only bridge between the page and Electron. The page sees `window.savigDesktop`; it never
// gets ipcRenderer or any Node API. The contract lives in
// packages/services/src/platform/desktopBridge.ts; apps/react/src/ui/desktopHost.ts and
// desktopIntegration.ts consume it.
import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type { DesktopOpenedFile, SavigDesktopBridge } from '../../../packages/services/src/platform/desktopBridge';
import { IPC } from './ipcChannels';

function subscribe<T extends unknown[]>(channel: string, listener: (...args: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]) => listener(...(args as T));
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const bridge: SavigDesktopBridge = {
  platform: process.platform,
  versions: { electron: process.versions.electron ?? '', chrome: process.versions.chrome ?? '' },
  saveFileAs: (options) => ipcRenderer.invoke(IPC.saveFileAs, options),
  saveFileTo: (options) => ipcRenderer.invoke(IPC.saveFileTo, options),
  saveFilesToFolder: (options) => ipcRenderer.invoke(IPC.saveFilesToFolder, options),
  openFile: (options) => ipcRenderer.invoke(IPC.openFile, options),
  confirm: (options) => ipcRenderer.invoke(IPC.confirm, options),
  askToSaveChanges: (options) => ipcRenderer.invoke(IPC.askToSaveChanges, options),
  setDocumentState: (state) => ipcRenderer.send(IPC.setDocumentState, state),
  takePendingOpen: () => ipcRenderer.invoke(IPC.takePendingOpen),
  onOpenFile: (listener) => subscribe<[DesktopOpenedFile]>(IPC.fileOpened, listener),
  onCloseRequested: (listener) => subscribe<[]>(IPC.closeRequested, listener),
  closeConfirmed: () => ipcRenderer.send(IPC.closeConfirmed),
  setMenu: (sections) => ipcRenderer.send(IPC.setMenu, sections),
  onMenuCommand: (listener) => subscribe<[string]>(IPC.menuCommand, listener),
  writeRecovery: (draft) => ipcRenderer.invoke(IPC.writeRecovery, draft),
  readRecovery: () => ipcRenderer.invoke(IPC.readRecovery),
  revealFile: (path) => ipcRenderer.send(IPC.revealFile, path),
  ffmpeg: {
    info: () => ipcRenderer.invoke(IPC.ffmpegInfo),
    open: () => ipcRenderer.invoke(IPC.ffmpegOpen),
    write: (job, name, bytes) => ipcRenderer.invoke(IPC.ffmpegWrite, job, name, bytes),
    exec: (job, args) => ipcRenderer.invoke(IPC.ffmpegExec, job, args),
    read: (job, name) => ipcRenderer.invoke(IPC.ffmpegRead, job, name),
    remove: (job, name) => ipcRenderer.invoke(IPC.ffmpegRemove, job, name),
    close: (job) => ipcRenderer.invoke(IPC.ffmpegClose, job),
    onProgress: (listener) => subscribe<[string, number]>(IPC.ffmpegProgress, listener),
  },
  onAgentRequest: (handler) =>
    subscribe<[number, string, unknown]>(IPC.agentRequest, (id, op, payload) => {
      handler(op, payload).then(
        (value) => ipcRenderer.send(IPC.agentReply, id, true, value),
        (e: unknown) => ipcRenderer.send(IPC.agentReply, id, false, e instanceof Error ? e.message : String(e)),
      );
    }),
};

contextBridge.exposeInMainWorld('savigDesktop', bridge);
