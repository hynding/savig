import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProject, type Project } from '@savig/engine';
import { addRect } from '@savig/core';
import { agentHistoryLabel, createAgentBridgeHandler, type AgentBridgeHost } from '@savig/services';
import { dispatchTool } from './editorLink';
import type { Session, ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const TOKEN = 'cd'.repeat(32);

/** A stand-in for the desktop editor: a document, a revision and a labeled history. */
class FakeEditor implements AgentBridgeHost {
  revision = 1;
  past: Array<{ project: Project; label: string }> = [];
  future: Array<{ project: Project; label: string }> = [];
  label = 'New document';
  constructor(public project: Project) {}
  userEdit(project: Project, label: string) {
    this.past.push({ project: this.project, label: this.label });
    this.future = [];
    this.project = project;
    this.label = label;
    this.revision++;
  }
  async getDocument() {
    return { revision: this.revision, name: 'Film.savig', project: JSON.parse(JSON.stringify(this.project)), sceneId: null, dirty: true };
  }
  async apply({ baseRevision, project, label }: { baseRevision: number; project: unknown; label: string }) {
    if (baseRevision !== this.revision) return { ok: false as const, revision: this.revision, reason: 'the document changed' };
    this.userEdit(project as Project, agentHistoryLabel(label));
    return { ok: true as const, revision: this.revision };
  }
  async undo(steps: number) {
    for (let i = 0; i < steps && this.past.length; i++) {
      const prev = this.past.pop()!;
      this.future.push({ project: this.project, label: this.label });
      this.project = prev.project;
      this.label = prev.label;
      this.revision++;
    }
    return this.history();
  }
  async redo() {
    return this.history();
  }
  async history() {
    return { labels: [...this.past.map((p) => p.label), this.label], redoable: this.future.length, revision: this.revision };
  }
}

let server: Server | null = null;

async function serve(editor: FakeEditor): Promise<string> {
  const handle = createAgentBridgeHandler(TOKEN, editor);
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      void handle({ method: req.method!, path: req.url!, authorization: req.headers.authorization, origin: req.headers.origin, host: req.headers.host, body }).then((out) => {
        res.writeHead(out.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out.body));
      });
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'savig-link-')), 'agent-bridge.json');
  writeFileSync(file, JSON.stringify({ version: 1, port, token: TOKEN, pid: 1 }));
  return file;
}

afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
});

describe('mcp/editor link', () => {
  it('explains how to turn the bridge on when no app is running', async () => {
    const s: Session = { project: createProject() };
    const r = await dispatchTool(s, 'connect_editor', { bridgeFile: '/nonexistent/agent-bridge.json' });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toMatch(/Allow AI Agent Connections/);
  });

  it('edits the open document: each tool call is one named step in the editor', async () => {
    const editor = new FakeEditor(addRect(createProject(), { x: 0, y: 0, width: 10, height: 10, id: 'bg' }).project);
    const file = await serve(editor);
    const s: Session = { project: createProject() };
    const c = await dispatchTool(s, 'connect_editor', { bridgeFile: file });
    expect(textOf(c)).toContain('Connected to the Savig editor: "Film.savig" (unsaved changes)');
    expect(s.project.objects.map((o) => o.id)).toEqual(['bg']);

    const r = await dispatchTool(s, 'add_rect', { id: 'box', x: 20, y: 20, width: 5, height: 5 });
    expect(textOf(r)).toContain('(Applied in the editor as "Agent: add_rect box".)');
    expect(editor.project.objects.map((o) => o.id)).toEqual(['bg', 'box']);
    expect(editor.label).toBe('Agent: add_rect box');

    // A read-only tool changes nothing in the editor.
    const rev = editor.revision;
    await dispatchTool(s, 'find_objects', {});
    expect(editor.revision).toBe(rev);

    // The user edits in the editor; the agent's next call sees it.
    editor.userEdit(addRect(editor.project, { x: 50, y: 50, width: 5, height: 5, id: 'user' }).project, 'Draw rect');
    await dispatchTool(s, 'set_notes', { objectId: 'user', notes: 'drawn by Steve' });
    expect(editor.project.objects.find((o) => o.id === 'user')!.notes).toBe('drawn by Steve');

    // undo / history act on the editor's History.
    const h = await dispatchTool(s, 'history', {});
    expect(textOf(h)).toMatch(/Agent: set_notes user$/m);
    await dispatchTool(s, 'undo', {});
    expect(editor.project.objects.find((o) => o.id === 'user')!.notes).toBeUndefined();
    expect(s.project.objects.find((o) => o.id === 'user')!.notes).toBeUndefined();

    // Files belong to the app while connected.
    expect((await dispatchTool(s, 'save_file', { path: '/tmp/x.savig' })).isError).toBe(true);

    const d = await dispatchTool(s, 'disconnect_editor', {});
    expect(textOf(d)).toContain('Disconnected from "Film.savig"');
    await dispatchTool(s, 'add_rect', { id: 'local', x: 0, y: 0, width: 1, height: 1 });
    expect(editor.project.objects.some((o) => o.id === 'local')).toBe(false);
  });

  it('re-runs a call once when the user edited between the read and the write', async () => {
    const editor = new FakeEditor(createProject());
    const file = await serve(editor);
    const s: Session = { project: createProject() };
    await dispatchTool(s, 'connect_editor', { bridgeFile: file });
    // Slip a user edit in right after the agent's read, once.
    const getDocument = editor.getDocument.bind(editor);
    let raced = false;
    editor.getDocument = async () => {
      const doc = await getDocument();
      if (!raced) {
        raced = true;
        editor.userEdit(addRect(editor.project, { x: 0, y: 0, width: 5, height: 5, id: 'user' }).project, 'Draw rect');
      }
      return doc;
    };
    const r = await dispatchTool(s, 'add_rect', { id: 'agent', x: 10, y: 10, width: 5, height: 5 });
    expect(r.isError).toBeFalsy();
    expect(editor.project.objects.map((o) => o.id).sort()).toEqual(['agent', 'user']);
  });

  it('follows document tabs: stops when the user switches, lists and switches tabs', async () => {
    /** Two tabs; the front one is what the bridge reads and edits. */
    class TabbedEditor extends FakeEditor {
      tabs = new Map<string, Project>([['doc-1', this.project], ['doc-2', addRect(createProject(), { x: 0, y: 0, width: 1, height: 1, id: 'other' }).project]]);
      front = 'doc-1';
      bringForward(id: string) {
        this.tabs.set(this.front, this.project);
        this.front = id;
        this.project = this.tabs.get(id)!;
        this.revision++;
      }
      async getDocument() {
        return { ...(await super.getDocument()), name: `${this.front}.savig`, documentId: this.front };
      }
      async apply(req: { baseRevision: number; project: unknown; label: string; documentId?: string }) {
        if (req.documentId !== undefined && req.documentId !== this.front) return { ok: false as const, revision: this.revision, reason: 'the user switched to another document tab' };
        return super.apply(req);
      }
      async listDocuments() {
        return [...this.tabs.keys()].map((id) => ({ id, name: `${id}.savig`, dirty: false, active: id === this.front }));
      }
      async switchDocument(id: string) {
        this.bringForward(id);
        return this.getDocument();
      }
    }
    const editor = new TabbedEditor(createProject());
    const file = await serve(editor);
    const s: Session = { project: createProject() };
    await dispatchTool(s, 'connect_editor', { bridgeFile: file });
    await dispatchTool(s, 'add_rect', { id: 'a', x: 0, y: 0, width: 5, height: 5 });
    expect(editor.project.objects.map((o) => o.id)).toEqual(['a']);

    editor.bringForward('doc-2'); // the user clicks another tab
    await expect(dispatchTool(s, 'add_rect', { id: 'b', x: 0, y: 0, width: 5, height: 5 })).rejects.toThrow(/another document to the front.*doc-2/);
    expect(editor.project.objects.map((o) => o.id)).toEqual(['other']);

    expect(textOf(await dispatchTool(s, 'list_editor_documents', {}))).toMatch(/ {2}doc-1 "doc-1.savig" <- this session\n\* doc-2 "doc-2.savig"/);
    expect(textOf(await dispatchTool(s, 'switch_editor_document', { id: 'doc-1' }))).toContain('now shows "doc-1.savig"');
    await dispatchTool(s, 'add_rect', { id: 'b', x: 0, y: 0, width: 5, height: 5 });
    expect(editor.project.objects.map((o) => o.id)).toEqual(['a', 'b']);
    expect(editor.tabs.get('doc-2')!.objects.map((o) => o.id)).toEqual(['other']);
    expect((await dispatchTool({ project: createProject() }, 'list_editor_documents', {})).isError).toBe(true);
  });
});
