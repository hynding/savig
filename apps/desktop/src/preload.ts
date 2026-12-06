// The only bridge between the page and Electron. The page sees `window.savigDesktop`; it never
// gets ipcRenderer or any Node API. Later slices add file, menu and export calls here.
import { contextBridge } from 'electron';

export interface SavigDesktopBridge {
  readonly platform: NodeJS.Platform;
  readonly versions: { readonly electron: string; readonly chrome: string };
}

const bridge: SavigDesktopBridge = {
  platform: process.platform,
  versions: { electron: process.versions.electron ?? '', chrome: process.versions.chrome ?? '' },
};

contextBridge.exposeInMainWorld('savigDesktop', bridge);
