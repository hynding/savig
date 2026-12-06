// The only bridge between the page and Electron. The page sees `window.savigDesktop`; it never
// gets ipcRenderer or any Node API. The contract lives in
// packages/services/src/platform/desktopBridge.ts; apps/react/src/ui/desktopHost.ts consumes it.
import { contextBridge, ipcRenderer } from 'electron';
import type { SavigDesktopBridge } from '../../../packages/services/src/platform/desktopBridge';
import { IPC } from './ipcChannels';

const bridge: SavigDesktopBridge = {
  platform: process.platform,
  versions: { electron: process.versions.electron ?? '', chrome: process.versions.chrome ?? '' },
  saveFileAs: (options) => ipcRenderer.invoke(IPC.saveFileAs, options),
  openFile: (options) => ipcRenderer.invoke(IPC.openFile, options),
  confirm: (options) => ipcRenderer.invoke(IPC.confirm, options),
};

contextBridge.exposeInMainWorld('savigDesktop', bridge);
