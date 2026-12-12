// Electron main process: one window running the same editor as the web build, served from the
// app:// protocol. The page gets no Node access (context isolation + sandbox); everything native
// goes through the preload bridge.
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, Menu, protocol, screen, session, shell } from 'electron';
import {
  APP_INDEX_URL,
  APP_SCHEME,
  CONTENT_SECURITY_POLICY,
  isAllowedNavigation,
  isExternalLink,
  mimeFor,
  resolveAppPath,
} from './protocol';
import { registerIpc } from './ipc';
import type { DocumentHost } from './ipc';
import { findDocumentArg } from './documents';
import { buildMenuTemplate } from './menu';
import type { DesktopMenuSection } from '../../../packages/services/src/platform/desktopBridge';
import { DEFAULT_SIZE, MIN_SIZE, parseWindowState, restorableBounds } from './windowState';
import type { WindowState } from './windowState';
import { IPC } from './ipcChannels';
import { readBridgeSetting, startAgentBridge, writeBridgeSetting, type RunningAgentBridge } from './agentBridge';
import { pageAgentHost } from './agentPage';

const devUrl = process.env.SAVIG_DESKTOP_DEV_URL || undefined;
const rendererDir = path.join(__dirname, 'renderer');

// Tests (and anyone wanting a clean profile) can point the app at its own data folder.
if (process.env.SAVIG_USER_DATA_DIR) app.setPath('userData', process.env.SAVIG_USER_DATA_DIR);

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

let documents: DocumentHost | null = null;
// Files the OS asked us to open before the app was ready (macOS sends open-file early).
const earlyOpens: string[] = [];
const openPath = (filePath: string): void => {
  if (documents) void documents.openPath(filePath);
  else earlyOpens.push(filePath);
};

// One running copy: a second launch focuses the existing window and hands it the file the user
// double-clicked (Windows/Linux pass it on the command line; macOS uses open-file).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    const file = findDocumentArg(argv);
    if (file) openPath(file);
  });
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    openPath(filePath);
  });
  app.whenReady().then(onReady);
}

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveAppPath(request.url, rendererDir);
    if (!file) return new Response('Not found', { status: 404 });
    try {
      const body = await readFile(file);
      return new Response(body, {
        headers: { 'content-type': mimeFor(file), 'content-security-policy': CONTENT_SECURITY_POLICY },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

// --- Window size and position, remembered between launches ---
const windowStateFile = (): string => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState(): WindowState | null {
  try {
    return parseWindowState(readFileSync(windowStateFile(), 'utf8'));
  } catch {
    return null;
  }
}

function trackWindowState(win: BrowserWindow): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = (): void => {
    timer = null;
    if (win.isDestroyed() || win.isMinimized()) return;
    const state: WindowState = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    try {
      writeFileSync(windowStateFile(), JSON.stringify(state));
    } catch {
      /* best effort */
    }
  };
  const later = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  win.on('resize', later);
  win.on('move', later);
  win.on('maximize', later);
  win.on('unmaximize', later);
  win.on('close', save);
}

// --- Menu bar: the page's registry-derived menus inside the platform's standard ones ---
let pageMenus: DesktopMenuSection[] = [];

function rebuildMenu(): void {
  const template = buildMenuTemplate({
    isMac: process.platform === 'darwin',
    appName: app.name,
    sections: pageMenus,
    recentFiles: documents?.recentFiles() ?? [],
    runCommand: (id) => {
      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      win?.webContents.send(IPC.menuCommand, id);
    },
    openRecent: (filePath) => void documents?.openPath(filePath),
    clearRecent: () => documents?.clearRecentFiles(),
    agentBridge: { enabled: agentBridgeWanted, toggle: () => void setAgentBridge(!agentBridgeWanted) },
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Live agent bridge (roadmap 15 slice 8): off unless the user allows it ---
const bridgeSettingFile = (): string => path.join(app.getPath('userData'), 'agent-bridge.json');
let agentBridgeWanted = false;
let agentBridge: RunningAgentBridge | null = null;
let agentHost: ReturnType<typeof pageAgentHost> | null = null;

async function setAgentBridge(on: boolean, remember = true): Promise<void> {
  agentBridgeWanted = on;
  if (remember) writeBridgeSetting(bridgeSettingFile(), on);
  if (on && !agentBridge) {
    agentHost ??= pageAgentHost(() => BrowserWindow.getAllWindows()[0], devUrl);
    try {
      agentBridge = await startAgentBridge(agentHost);
    } catch (e) {
      agentBridgeWanted = false;
      console.error('agent bridge failed to start', e);
    }
  } else if (!on && agentBridge) {
    const running = agentBridge;
    agentBridge = null;
    await running.stop();
  }
  rebuildMenu();
}

function createWindow(): BrowserWindow {
  const saved = loadWindowState();
  const bounds = restorableBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
  const win = new BrowserWindow({
    ...(bounds ?? DEFAULT_SIZE),
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    title: 'Savig',
    backgroundColor: '#1e1e1e',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => {
    if (bounds && saved?.maximized) win.maximize();
    win.show();
  });
  trackWindowState(win);

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, devUrl)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalLink(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  documents?.attachWindow(win);
  void win.loadURL(devUrl ?? APP_INDEX_URL);
  return win;
}

function onReady(): void {
  registerAppProtocol();
  documents = registerIpc(devUrl);
  documents.onMenu((sections) => {
    pageMenus = sections;
    rebuildMenu();
  });
  documents.onRecentChanged(rebuildMenu);
  // Replace Electron's default menu (its Reload / DevTools shortcuts) before the page loads.
  rebuildMenu();
  // The editor needs no camera, microphone, location or notifications: refuse every request.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  createWindow();
  // SAVIG_AGENT_BRIDGE=1 turns the bridge on for this run without changing the saved choice.
  if (process.env.SAVIG_AGENT_BRIDGE === '1') void setAgentBridge(true, false);
  else if (readBridgeSetting(bridgeSettingFile())) void setAgentBridge(true, false);
  const launchFile = findDocumentArg(process.argv);
  for (const file of [...earlyOpens.splice(0), ...(launchFile ? [launchFile] : [])]) void documents.openPath(file);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

app.on('will-quit', () => {
  void agentBridge?.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
