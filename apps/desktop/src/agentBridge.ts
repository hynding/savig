// Live agent bridge server (roadmap 15 slice 8). Off until the user turns on Help > Allow AI Agent
// Connections (or SAVIG_AGENT_BRIDGE=1 starts it). Then an HTTP server on 127.0.0.1 with a random
// port and token answers the protocol in packages/services/src/platform/agentBridge.ts, and an
// owner-only info file tells the MCP server where it is. No Electron import here, so it is tested
// in plain Node; main.ts supplies the host that forwards to the page.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AGENT_BRIDGE_DIR,
  AGENT_BRIDGE_FILE,
  AGENT_BRIDGE_MAX_BODY,
  AGENT_BRIDGE_VERSION,
  createAgentBridgeHandler,
  parseAgentBridgeInfo,
  type AgentBridgeHost,
  type AgentBridgeInfo,
} from '../../../packages/services/src/platform/agentBridge';

/** The info file: SAVIG_AGENT_BRIDGE_FILE, else ~/.savig/agent-bridge.json. */
export function agentBridgeInfoPath(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  return env.SAVIG_AGENT_BRIDGE_FILE || path.join(home, AGENT_BRIDGE_DIR, AGENT_BRIDGE_FILE);
}

export interface RunningAgentBridge {
  port: number;
  infoPath: string;
  stop(): Promise<void>;
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > AGENT_BRIDGE_MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Starts the server and writes the info file (owner-only). */
export async function startAgentBridge(host: AgentBridgeHost, infoPath = agentBridgeInfoPath()): Promise<RunningAgentBridge> {
  const token = randomBytes(32).toString('hex');
  const handle = createAgentBridgeHandler(token, host);
  const server: Server = createServer((req, res) => {
    void (async () => {
      const body = await readBody(req).catch(() => null);
      const out =
        body === null
          ? { status: 413, body: { error: 'too large' } }
          : await handle({
              method: req.method ?? 'GET',
              path: req.url ?? '/',
              authorization: req.headers.authorization,
              origin: req.headers.origin,
              host: req.headers.host,
              body,
            });
      const text = JSON.stringify(out.body);
      res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(text);
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const info: AgentBridgeInfo = { version: AGENT_BRIDGE_VERSION, port, token, pid: process.pid };
  mkdirSync(path.dirname(infoPath), { recursive: true, mode: 0o700 });
  writeFileSync(infoPath, JSON.stringify(info), { mode: 0o600 });
  try {
    chmodSync(infoPath, 0o600); // an existing file keeps its old mode otherwise
  } catch {
    /* Windows: the user's profile folder is already private */
  }
  return {
    port,
    infoPath,
    stop: async () => {
      // Remove the info file only if it is still ours (another copy may have replaced it).
      try {
        const current = parseAgentBridgeInfo(readFileSync(infoPath, 'utf8'));
        if (current?.token === token) rmSync(infoPath, { force: true });
      } catch {
        /* already gone */
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections?.();
    },
  };
}

/** Remembered on/off choice (userData/agent-bridge.json). Default off. */
export function readBridgeSetting(file: string): boolean {
  try {
    return (JSON.parse(readFileSync(file, 'utf8')) as { enabled?: unknown }).enabled === true;
  } catch {
    return false;
  }
}

export function writeBridgeSetting(file: string, enabled: boolean): void {
  try {
    writeFileSync(file, JSON.stringify({ enabled }));
  } catch {
    /* best effort */
  }
}
