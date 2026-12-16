// Forwards live-agent-bridge calls (roadmap 15 slice 8) from main to the editor page and back. The
// page answers through window.savigDesktop.onAgentRequest (see apps/react agentBridgeHost.ts).
import { ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron';
import type { AgentBridgeHost } from '../../../packages/services/src/platform/agentBridge';
import { isAllowedNavigation } from './protocol';
import { IPC } from './ipcChannels';

const TIMEOUT_MS = 30_000;

export function pageAgentHost(getWindow: () => BrowserWindow | undefined, devUrl: string | undefined): AgentBridgeHost {
  let seq = 0;
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout>; sender: number }>();
  ipcMain.on(IPC.agentReply, (event: IpcMainEvent, id: unknown, ok: unknown, value: unknown) => {
    if (!isAllowedNavigation(event.senderFrame?.url ?? '', devUrl)) return;
    const p = typeof id === 'number' ? pending.get(id) : undefined;
    if (!p || p.sender !== event.sender.id) return;
    pending.delete(id as number);
    clearTimeout(p.timer);
    if (ok === true) p.resolve(value);
    else p.reject(new Error(typeof value === 'string' ? value : 'the editor refused the request'));
  });
  const ask = <T>(op: string, payload?: unknown): Promise<T> => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return Promise.reject(new Error('no editor window is open'));
    const id = ++seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('the editor did not answer'));
      }, TIMEOUT_MS);
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer, sender: win.webContents.id });
      win.webContents.send(IPC.agentRequest, id, op, payload);
    });
  };
  return {
    getDocument: () => ask('getDocument'),
    apply: (req) => ask('apply', req),
    undo: (steps) => ask('undo', steps),
    redo: (steps) => ask('redo', steps),
    history: () => ask('history'),
    listDocuments: () => ask('listDocuments'),
    switchDocument: (id) => ask('switchDocument', id),
  };
}
