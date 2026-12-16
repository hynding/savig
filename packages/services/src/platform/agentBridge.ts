// Live agent bridge (roadmap 15 slice 8, spec 2026-12-12-agent-tooling): lets the MCP server edit the
// document open in the desktop app. The desktop main process serves this protocol over HTTP on
// 127.0.0.1 (only while the user has turned it on), and the MCP server is the client. Every edit
// arrives as a whole project plus a label and becomes one named History step in the editor.
//
// This module is the shared, transport-free part: message types, the info-file format and a pure
// request handler. No Node or DOM imports, so main, the page and the MCP server can all use it.

/** Where the desktop app advertises a running bridge: `~/.savig/agent-bridge.json` unless the
 *  SAVIG_AGENT_BRIDGE_FILE environment variable names another file (both sides honour it). */
export const AGENT_BRIDGE_DIR = '.savig';
export const AGENT_BRIDGE_FILE = 'agent-bridge.json';
export const AGENT_BRIDGE_VERSION = 1;
/** Largest request body the bridge accepts (a project with inline images can be big). */
export const AGENT_BRIDGE_MAX_BODY = 64 * 1024 * 1024;
/** Longest History label an agent edit can carry (after the "Agent: " prefix). */
export const AGENT_LABEL_MAX = 80;

export interface AgentBridgeInfo {
  version: number;
  port: number;
  token: string;
  pid: number;
}

/** Reads the info file's text; null when it is not a usable bridge description. */
export function parseAgentBridgeInfo(text: string): AgentBridgeInfo | null {
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (v.version !== AGENT_BRIDGE_VERSION) return null;
    if (typeof v.port !== 'number' || !Number.isInteger(v.port) || v.port <= 0 || v.port > 65535) return null;
    if (typeof v.token !== 'string' || !/^[0-9a-f]{32,128}$/.test(v.token)) return null;
    return { version: AGENT_BRIDGE_VERSION, port: v.port, token: v.token, pid: typeof v.pid === 'number' ? v.pid : 0 };
  } catch {
    return null;
  }
}

/** The open document as the agent sees it. `revision` changes with every edit (the user's too). */
export interface AgentBridgeDocument {
  revision: number;
  /** The document's name (file name, or the project name when unsaved). */
  name: string;
  /** The project JSON (Project). */
  project: unknown;
  /** The scene the user is looking at in a multi-scene project. */
  sceneId: string | null;
  /** Unsaved changes in the editor. */
  dirty: boolean;
  /** The document tab this is (roadmap 18 document tabs). Absent from older apps. */
  documentId?: string;
}

/** One open document tab in the editor (roadmap 18). */
export interface AgentBridgeDocumentTab {
  id: string;
  name: string;
  dirty: boolean;
  /** The tab in front: the one the bridge reads and edits. */
  active: boolean;
}

export interface AgentBridgeApply {
  /** The revision the edit was made on; a different current revision is a conflict. */
  baseRevision: number;
  project: unknown;
  /** Names the History step ("Agent: <label>"). */
  label: string;
  /** The document tab the edit was made on; another tab in front is a conflict. */
  documentId?: string;
}

export type AgentBridgeApplyResult = { ok: true; revision: number } | { ok: false; revision: number; reason: string };

export interface AgentBridgeHistory {
  /** Step labels, oldest first, ending with the current state. */
  labels: string[];
  /** How many undone steps can be redone. */
  redoable: number;
  revision: number;
}

/** What the bridge needs from the editor. In the desktop app main forwards each call to the page. */
export interface AgentBridgeHost {
  getDocument(): Promise<AgentBridgeDocument>;
  apply(req: AgentBridgeApply): Promise<AgentBridgeApplyResult>;
  undo(steps: number): Promise<AgentBridgeHistory>;
  redo(steps: number): Promise<AgentBridgeHistory>;
  history(): Promise<AgentBridgeHistory>;
  /** Open document tabs, in order (roadmap 18). */
  listDocuments?(): Promise<AgentBridgeDocumentTab[]>;
  /** Bring a tab to the front; the bridge then reads and edits it. */
  switchDocument?(id: string): Promise<AgentBridgeDocument>;
}

export interface AgentBridgeRequest {
  method: string;
  path: string;
  /** The Authorization header ("Bearer <token>"). */
  authorization?: string;
  /** Browsers send Origin; the bridge refuses any request that has one. */
  origin?: string;
  /** The Host header: must be loopback, which stops DNS-rebinding pages. */
  host?: string;
  body?: string;
}

export interface AgentBridgeResponse {
  status: number;
  body: unknown;
}

/** Compares without an early exit, so timing says nothing about how much of a token matched. */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/** History label for an agent edit: "Agent: add rect", trimmed and capped. */
export function agentHistoryLabel(label: string): string {
  const clean = label.replace(/\s+/g, ' ').trim().slice(0, AGENT_LABEL_MAX) || 'edit';
  return `Agent: ${clean}`;
}

function steps(body: Record<string, unknown>): number {
  const n = body.steps;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 ? Math.min(n, 100) : 1;
}

/** The bridge's request handler: auth, routing and argument checks; the host does the work. */
export function createAgentBridgeHandler(token: string, host: AgentBridgeHost): (req: AgentBridgeRequest) => Promise<AgentBridgeResponse> {
  return async (req) => {
    if (req.origin) return { status: 403, body: { error: 'browser requests are not allowed' } };
    if (req.host !== undefined && !LOOPBACK_HOST.test(req.host)) return { status: 403, body: { error: 'bad host' } };
    const auth = req.authorization ?? '';
    if (!auth.startsWith('Bearer ') || !sameToken(auth.slice(7), token)) return { status: 401, body: { error: 'bad token' } };
    let body: Record<string, unknown> = {};
    if (req.body) {
      if (req.body.length > AGENT_BRIDGE_MAX_BODY) return { status: 413, body: { error: 'too large' } };
      try {
        const parsed: unknown = JSON.parse(req.body);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 400, body: { error: 'body must be a JSON object' } };
        body = parsed as Record<string, unknown>;
      } catch {
        return { status: 400, body: { error: 'body is not JSON' } };
      }
    }
    const route = `${req.method.toUpperCase()} ${req.path.split('?')[0]}`;
    try {
      switch (route) {
        case 'GET /v1/ping':
          return { status: 200, body: { ok: true, version: AGENT_BRIDGE_VERSION } };
        case 'GET /v1/document':
          return { status: 200, body: await host.getDocument() };
        case 'POST /v1/document': {
          const { baseRevision, project, label, documentId } = body;
          if (typeof baseRevision !== 'number' || !project || typeof project !== 'object' || typeof label !== 'string') {
            return { status: 400, body: { error: 'need baseRevision, project and label' } };
          }
          if (documentId !== undefined && typeof documentId !== 'string') return { status: 400, body: { error: 'documentId must be a string' } };
          const r = await host.apply({ baseRevision, project, label, ...(documentId !== undefined ? { documentId } : {}) });
          return { status: r.ok ? 200 : 409, body: r };
        }
        case 'POST /v1/undo':
          return { status: 200, body: await host.undo(steps(body)) };
        case 'POST /v1/redo':
          return { status: 200, body: await host.redo(steps(body)) };
        case 'GET /v1/history':
          return { status: 200, body: await host.history() };
        case 'GET /v1/documents':
          if (!host.listDocuments) return { status: 404, body: { error: 'this editor has no document tabs' } };
          return { status: 200, body: await host.listDocuments() };
        case 'POST /v1/documents/switch': {
          if (!host.switchDocument) return { status: 404, body: { error: 'this editor has no document tabs' } };
          const { id } = body;
          if (typeof id !== 'string' || id.length === 0 || id.length > 100) return { status: 400, body: { error: 'need the document id' } };
          return { status: 200, body: await host.switchDocument(id) };
        }
        default:
          return { status: 404, body: { error: `no route ${route}` } };
      }
    } catch (e) {
      return { status: 500, body: { error: e instanceof Error ? e.message : String(e) } };
    }
  };
}
