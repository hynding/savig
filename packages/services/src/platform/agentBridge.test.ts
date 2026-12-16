import { describe, it, expect, vi } from 'vitest';
import { agentHistoryLabel, createAgentBridgeHandler, parseAgentBridgeInfo, type AgentBridgeHost } from './agentBridge';

const TOKEN = 'ab'.repeat(32);

function host(): AgentBridgeHost {
  return {
    getDocument: vi.fn(async () => ({ revision: 3, name: 'Film.savig', project: { meta: {} }, sceneId: null, dirty: false })),
    apply: vi.fn(async (r) => (r.baseRevision === 3 ? { ok: true as const, revision: 4 } : { ok: false as const, revision: 3, reason: 'changed' })),
    undo: vi.fn(async (n) => ({ labels: ['New document'], redoable: n, revision: 5 })),
    redo: vi.fn(async () => ({ labels: ['New document', 'Draw rect'], redoable: 0, revision: 6 })),
    history: vi.fn(async () => ({ labels: ['New document'], redoable: 0, revision: 3 })),
  };
}

const auth = `Bearer ${TOKEN}`;

describe('agent bridge handler', () => {
  it('refuses browsers, foreign hosts and bad tokens before doing anything', async () => {
    const h = host();
    const handle = createAgentBridgeHandler(TOKEN, h);
    expect((await handle({ method: 'GET', path: '/v1/document', authorization: auth, origin: 'https://evil.example' })).status).toBe(403);
    expect((await handle({ method: 'GET', path: '/v1/document', authorization: auth, host: 'evil.example:1234' })).status).toBe(403);
    expect((await handle({ method: 'GET', path: '/v1/document', authorization: 'Bearer nope' })).status).toBe(401);
    expect((await handle({ method: 'GET', path: '/v1/document' })).status).toBe(401);
    expect(h.getDocument).not.toHaveBeenCalled();
    expect((await handle({ method: 'GET', path: '/v1/ping', authorization: auth, host: '127.0.0.1:5555' })).status).toBe(200);
  });

  it('routes document reads, edits (409 on a stale revision), undo/redo and history', async () => {
    const h = host();
    const handle = createAgentBridgeHandler(TOKEN, h);
    expect(await handle({ method: 'GET', path: '/v1/document', authorization: auth })).toMatchObject({ status: 200, body: { revision: 3, name: 'Film.savig' } });
    const post = (body: unknown) => handle({ method: 'POST', path: '/v1/document', authorization: auth, body: JSON.stringify(body) });
    expect(await post({ baseRevision: 3, project: { meta: {} }, label: 'add_rect' })).toEqual({ status: 200, body: { ok: true, revision: 4 } });
    expect(await post({ baseRevision: 2, project: { meta: {} }, label: 'add_rect' })).toMatchObject({ status: 409, body: { ok: false, reason: 'changed' } });
    expect((await post({ project: {} })).status).toBe(400);
    expect((await handle({ method: 'POST', path: '/v1/document', authorization: auth, body: '{nope' })).status).toBe(400);
    expect(await handle({ method: 'POST', path: '/v1/undo', authorization: auth, body: '{"steps":2}' })).toMatchObject({ body: { redoable: 2 } });
    expect(h.undo).toHaveBeenCalledWith(2);
    await handle({ method: 'POST', path: '/v1/redo', authorization: auth });
    expect(h.redo).toHaveBeenCalledWith(1);
    expect((await handle({ method: 'GET', path: '/v1/history', authorization: auth })).status).toBe(200);
    expect((await handle({ method: 'DELETE', path: '/v1/document', authorization: auth })).status).toBe(404);
  });

  it('reports a host failure as a 500 with its message', async () => {
    const h = host();
    h.getDocument = async () => {
      throw new Error('no editor window is open');
    };
    expect(await createAgentBridgeHandler(TOKEN, h)({ method: 'GET', path: '/v1/document', authorization: auth })).toEqual({ status: 500, body: { error: 'no editor window is open' } });
  });
});

describe('agent bridge helpers', () => {
  it('parses only well-formed info files', () => {
    expect(parseAgentBridgeInfo(JSON.stringify({ version: 1, port: 4321, token: TOKEN, pid: 9 }))).toEqual({ version: 1, port: 4321, token: TOKEN, pid: 9 });
    expect(parseAgentBridgeInfo(JSON.stringify({ version: 2, port: 4321, token: TOKEN }))).toBeNull();
    expect(parseAgentBridgeInfo(JSON.stringify({ version: 1, port: 0, token: TOKEN }))).toBeNull();
    expect(parseAgentBridgeInfo(JSON.stringify({ version: 1, port: 80, token: 'short' }))).toBeNull();
    expect(parseAgentBridgeInfo('nope')).toBeNull();
  });

  it('names History steps', () => {
    expect(agentHistoryLabel('add_rect  box')).toBe('Agent: add_rect box');
    expect(agentHistoryLabel('   ')).toBe('Agent: edit');
    expect(agentHistoryLabel('x'.repeat(200)).length).toBe('Agent: '.length + 80);
  });

  it('serves document tabs when the editor has them', async () => {
    const plain = createAgentBridgeHandler(TOKEN, host());
    expect((await plain({ method: 'GET', path: '/v1/documents', authorization: auth })).status).toBe(404);
    const h: AgentBridgeHost = {
      ...host(),
      listDocuments: vi.fn(async () => [{ id: 'doc-1', name: 'Film', dirty: false, active: true }]),
      switchDocument: vi.fn(async () => ({ revision: 9, name: 'B', project: {}, sceneId: null, dirty: false, documentId: 'doc-2' })),
    };
    const handle = createAgentBridgeHandler(TOKEN, h);
    expect(await handle({ method: 'GET', path: '/v1/documents', authorization: auth })).toEqual({ status: 200, body: [{ id: 'doc-1', name: 'Film', dirty: false, active: true }] });
    expect((await handle({ method: 'POST', path: '/v1/documents/switch', authorization: auth, body: '{}' })).status).toBe(400);
    expect((await handle({ method: 'POST', path: '/v1/documents/switch', authorization: auth, body: '{"id":"doc-2"}' })).body).toMatchObject({ documentId: 'doc-2' });
    expect(h.switchDocument).toHaveBeenCalledWith('doc-2');
    const bad = await handle({ method: 'POST', path: '/v1/document', authorization: auth, body: JSON.stringify({ baseRevision: 3, project: {}, label: 'x', documentId: 5 }) });
    expect(bad.status).toBe(400);
    await handle({ method: 'POST', path: '/v1/document', authorization: auth, body: JSON.stringify({ baseRevision: 3, project: {}, label: 'x', documentId: 'doc-1' }) });
    expect(h.apply).toHaveBeenCalledWith({ baseRevision: 3, project: {}, label: 'x', documentId: 'doc-1' });
  });
});

