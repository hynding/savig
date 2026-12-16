/** Live link to the desktop editor (roadmap 15 slice 8, spec 2026-12-12-agent-tooling). After
 *  connect_editor, every tool works on the document open in the Savig desktop app: the server reads
 *  it before the call and sends the result back as ONE named History step ("Agent: add_rect box").
 *  If the user edited in between, the call re-runs once on the fresh document. undo / redo /
 *  history act on the editor's own History. The bridge must be allowed in the app first
 *  (Help > Allow AI Agent Connections). */
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Project } from '@savig/engine';
import {
  AGENT_BRIDGE_DIR,
  AGENT_BRIDGE_FILE,
  agentHistoryLabel,
  parseAgentBridgeInfo,
  type AgentBridgeApplyResult,
  type AgentBridgeDocument,
  type AgentBridgeDocumentTab,
  type AgentBridgeHistory,
} from '@savig/services';
import { edited, historyLabel, runTool, type Session, type ToolResult } from './tools';
import { checkRead } from './sandbox';

export interface EditorLink {
  url: string;
  token: string;
  /** The editor revision this session's project was read at. */
  revision: number;
  name: string;
  /** The document tab this session edits (roadmap 18). Absent with an app that has no tabs. */
  documentId?: string;
}

/** The bridge info file: SAVIG_AGENT_BRIDGE_FILE, else ~/.savig/agent-bridge.json. */
export function defaultBridgeFile(env: NodeJS.ProcessEnv = process.env): string {
  return env.SAVIG_AGENT_BRIDGE_FILE || path.join(os.homedir(), AGENT_BRIDGE_DIR, AGENT_BRIDGE_FILE);
}

const text = (s: string) => ({ type: 'text' as const, text: s });
const fail = (s: string): ToolResult => ({ isError: true, content: [text(s)] });

/** Tools that make no sense against the live editor: it owns its file. */
const LOCAL_ONLY = new Set(['open_file', 'save_file']);

async function call<T>(link: Pick<EditorLink, 'url' | 'token'>, method: 'GET' | 'POST', route: string, body?: unknown): Promise<{ status: number; body: T }> {
  let res: Response;
  try {
    res = await fetch(`${link.url}${route}`, {
      method,
      headers: { authorization: `Bearer ${link.token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new Error(`The Savig editor is not reachable (${e instanceof Error ? e.message : String(e)}). Is the app still open with agent connections allowed? disconnect_editor to work offline.`);
  }
  const parsed = (await res.json().catch(() => ({}))) as T;
  if (res.status === 401) throw new Error('The editor refused the connection token (the app was restarted?). Run connect_editor again.');
  if (res.status >= 500 || res.status === 400 || res.status === 404) {
    throw new Error(`Editor error: ${(parsed as { error?: string }).error ?? res.status}`);
  }
  return { status: res.status, body: parsed };
}

/** Read the editor's document into the session. */
async function pull(session: Session, link: EditorLink): Promise<AgentBridgeDocument> {
  const { body: doc } = await call<AgentBridgeDocument>(link, 'GET', '/v1/document');
  // Document tabs (roadmap 18): never carry on in a document the agent wasn't working on.
  if (link.documentId && doc.documentId && doc.documentId !== link.documentId) {
    throw new Error(
      `The user brought another document to the front in the editor ("${doc.name}", id "${doc.documentId}"). Nothing changed. ` +
        'list_editor_documents shows the open tabs; switch_editor_document picks the one to work on.',
    );
  }
  if (doc.documentId) link.documentId = doc.documentId;
  link.revision = doc.revision;
  link.name = doc.name;
  const changed = session.project !== doc.project;
  session.project = doc.project as Project;
  // Follow the user's scene unless the agent picked one that still exists.
  const scenes = session.project.scenes;
  if (!scenes) delete session.currentSceneId;
  else if (!session.currentSceneId || !scenes.some((s) => s.id === session.currentSceneId)) session.currentSceneId = doc.sceneId ?? scenes[0]?.id;
  if (session.editingSymbolId && !session.project.assets.some((a) => a.id === session.editingSymbolId && a.kind === 'symbol')) delete session.editingSymbolId;
  if (changed) {
    // The editor keeps the History now; the local stacks would only confuse undo.
    session.history = [];
    session.future = [];
  }
  return doc;
}

export async function connectEditor(session: Session, args: Record<string, unknown>): Promise<ToolResult> {
  const explicit = typeof args.bridgeFile === 'string' && args.bridgeFile ? args.bridgeFile : undefined;
  let file: string;
  try {
    // The default bridge file is the server's own choice; one the agent names must be readable.
    file = explicit ? checkRead(session.sandbox, explicit, 'connect_editor') : defaultBridgeFile();
  } catch (e) {
    return fail((e as Error).message);
  }
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return fail(
      `connect_editor: no running Savig desktop app found (${file} is missing). Open the app and turn on Help > Allow AI Agent Connections, then try again.`,
    );
  }
  const info = parseAgentBridgeInfo(raw);
  if (!info) return fail(`connect_editor: ${file} is not a Savig agent-bridge file.`);
  const link: EditorLink = { url: `http://127.0.0.1:${info.port}`, token: info.token, revision: 0, name: '' };
  await call(link, 'GET', '/v1/ping');
  session.editor = link;
  delete session.filePath;
  delete session.binaries;
  const doc = await pull(session, link);
  return edited(
    session,
    `Connected to the Savig editor: "${doc.name}"${doc.dirty ? ' (unsaved changes)' : ''}. Tools now edit that document; each edit is one "Agent: …" step in its History. The user saves the file; disconnect_editor to work on a local copy.`,
  );
}

export function disconnectEditor(session: Session): ToolResult {
  if (!session.editor) return fail('disconnect_editor: not connected.');
  const name = session.editor.name;
  delete session.editor;
  return { content: [text(`Disconnected from "${name}". The session keeps a local copy of the document; save_file writes it to a file.`)] };
}

function historyText(h: AgentBridgeHistory): string {
  const recent = h.labels.slice(-10);
  return `Editor history (${h.labels.length} steps, ${h.redoable} redoable), latest last:\n${recent.map((l, i) => `${h.labels.length - recent.length + i}. ${l}`).join('\n')}`;
}

/** Run a tool against the linked editor. */
export async function runLinkedTool(session: Session, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const link = session.editor!;
  if (LOCAL_ONLY.has(name)) return fail(`${name}: while connected to the editor, the app owns the file (the user saves it there). disconnect_editor first to work with files.`);
  if (name === 'undo' || name === 'redo') {
    const steps = Math.max(1, Math.floor((args.steps as number | undefined) ?? 1));
    const { body: h } = await call<AgentBridgeHistory>(link, 'POST', `/v1/${name}`, { steps });
    await pull(session, link);
    return edited(session, `${name === 'undo' ? 'Undid' : 'Redid'} in the editor.\n${historyText(h)}`);
  }
  if (name === 'history') {
    const { body: h } = await call<AgentBridgeHistory>(link, 'GET', '/v1/history');
    return { content: [text(historyText(h))] };
  }
  if (name === 'list_editor_documents') {
    const { body: tabs } = await call<AgentBridgeDocumentTab[]>(link, 'GET', '/v1/documents');
    const mine = link.documentId;
    return {
      content: [
        text(
          `Open documents in the editor (front one marked *):\n${tabs
            .map((t) => `${t.active ? '*' : ' '} ${t.id} ${JSON.stringify(t.name)}${t.dirty ? ' (unsaved changes)' : ''}${t.id === mine ? ' <- this session' : ''}`)
            .join('\n')}`,
        ),
      ],
    };
  }
  if (name === 'switch_editor_document') {
    const id = args.id;
    if (typeof id !== 'string' || !id) return fail('switch_editor_document: give the document id (list_editor_documents shows them).');
    await call<AgentBridgeDocument>(link, 'POST', '/v1/documents/switch', { id });
    delete link.documentId;
    const doc = await pull(session, link);
    session.history = [];
    session.future = [];
    return edited(session, `The editor now shows "${doc.name}"; tools edit that document.`);
  }
  for (let attempt = 1; ; attempt++) {
    await pull(session, link);
    const before = session.project;
    const result = runTool(session, name, args);
    if (result.isError || session.project === before) return result;
    const label = historyLabel(name, args);
    const { body: r } = await call<AgentBridgeApplyResult>(link, 'POST', '/v1/document', {
      baseRevision: link.revision,
      project: session.project,
      label,
      ...(link.documentId ? { documentId: link.documentId } : {}),
    });
    if (r.ok) {
      link.revision = r.revision;
      session.history = [];
      session.future = [];
      const note = text(`(Applied in the editor as "${agentHistoryLabel(label)}".)`);
      return { ...result, content: [note, ...result.content] };
    }
    if (attempt >= 2) {
      session.project = before;
      return fail(`${name}: the editor did not take the edit (${r.reason}). Nothing changed; try again.`);
    }
    // The user changed the document meanwhile: run the tool again on the fresh copy.
  }
}

/** The MCP server's entry point for a tool call: the editor-link tools, then either the linked
 *  path or the local one (runTool). */
export async function dispatchTool(session: Session, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  if (name === 'connect_editor') return connectEditor(session, args);
  if (name === 'disconnect_editor') return disconnectEditor(session);
  if (session.editor) return runLinkedTool(session, name, args);
  return runTool(session, name, args);
}
