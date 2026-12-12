import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agentBridgeInfoPath, readBridgeSetting, startAgentBridge, writeBridgeSetting } from './agentBridge';

const host = {
  getDocument: async () => ({ revision: 1, name: 'Untitled', project: { meta: { name: 'Untitled' } }, sceneId: null, dirty: false }),
  apply: async () => ({ ok: true as const, revision: 2 }),
  undo: async () => ({ labels: [], redoable: 0, revision: 1 }),
  redo: async () => ({ labels: [], redoable: 0, revision: 1 }),
  history: async () => ({ labels: ['New document'], redoable: 0, revision: 1 }),
};

describe('desktop agent bridge server', () => {
  it('serves the protocol on loopback, writes an owner-only info file and removes it on stop', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'savig-bridge-'));
    const infoPath = path.join(dir, 'nested', 'agent-bridge.json');
    const bridge = await startAgentBridge(host, infoPath);
    try {
      const info = JSON.parse(readFileSync(infoPath, 'utf8')) as { port: number; token: string; version: number };
      expect(info).toMatchObject({ version: 1, port: bridge.port });
      expect(info.token).toMatch(/^[0-9a-f]{64}$/);
      if (process.platform !== 'win32') expect(statSync(infoPath).mode & 0o777).toBe(0o600);
      const url = `http://127.0.0.1:${bridge.port}`;
      const doc = await fetch(`${url}/v1/document`, { headers: { authorization: `Bearer ${info.token}` } });
      expect(doc.status).toBe(200);
      expect(await doc.json()).toMatchObject({ name: 'Untitled', revision: 1 });
      expect((await fetch(`${url}/v1/document`)).status).toBe(401);
      expect((await fetch(`${url}/v1/document`, { headers: { authorization: `Bearer ${info.token}`, origin: 'https://example.com' } })).status).toBe(403);
    } finally {
      await bridge.stop();
    }
    expect(existsSync(infoPath)).toBe(false);
  });

  it('finds the info file from the environment or the home folder', () => {
    expect(agentBridgeInfoPath({ SAVIG_AGENT_BRIDGE_FILE: '/tmp/x.json' }, '/home/u')).toBe('/tmp/x.json');
    expect(agentBridgeInfoPath({}, '/home/u')).toBe(path.join('/home/u', '.savig', 'agent-bridge.json'));
  });

  it('remembers the on/off choice, off by default', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'savig-setting-')), 'agent-bridge.json');
    expect(readBridgeSetting(file)).toBe(false);
    writeBridgeSetting(file, true);
    expect(readBridgeSetting(file)).toBe(true);
  });
});
