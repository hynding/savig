// Electron main process: one window running the same editor as the web build, served from the
// app:// protocol. The page gets no Node access (context isolation + sandbox); everything native
// goes through the preload bridge.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, protocol, session, shell } from 'electron';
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

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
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
  win.once('ready-to-show', () => win.show());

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
  // The editor needs no camera, microphone, location or notifications: refuse every request.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  createWindow();
  const launchFile = findDocumentArg(process.argv);
  for (const file of [...earlyOpens.splice(0), ...(launchFile ? [launchFile] : [])]) void documents.openPath(file);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
