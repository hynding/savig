import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProject, type Project } from '@savig/engine';
import { addRect } from '@savig/core';
import { useEditor } from './store/store';
import { createEditorAgentHost, type EditorAgentHost } from './agentBridgeHost';

let host: EditorAgentHost;
const st = () => useEditor.getState();

beforeEach(() => {
  st().setProject(createProject({ name: 'Film' }));
  host = createEditorAgentHost();
});
afterEach(() => host.dispose());

describe('editor agent host', () => {
  it('serves the open document and applies an agent edit as one named History step', async () => {
    const doc = await host.getDocument();
    expect(doc).toMatchObject({ name: 'Film', sceneId: null });
    const next = addRect(doc.project as Project, { x: 0, y: 0, width: 10, height: 10, id: 'box' }).project;
    const r = await host.apply({ baseRevision: doc.revision, project: JSON.parse(JSON.stringify(next)), label: 'add_rect box' });
    expect(r).toEqual({ ok: true, revision: doc.revision + 1 });
    expect(st().history.present.objects.map((o) => o.id)).toEqual(['box']);
    expect(st().historyLabels.present).toBe('Agent: add_rect box');
    const h = await host.history();
    expect(h.labels.at(-1)).toBe('Agent: add_rect box');

    // The user's undo takes it back like any other step.
    await host.undo(1);
    expect(st().history.present.objects).toEqual([]);
    expect((await host.history()).redoable).toBe(1);
    await host.redo(1);
    expect(st().history.present.objects.map((o) => o.id)).toEqual(['box']);
  });

  it('refuses an edit made on an older revision', async () => {
    const doc = await host.getDocument();
    st().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 }); // the user edits meanwhile
    const r = await host.apply({ baseRevision: doc.revision, project: doc.project, label: 'x' });
    expect(r).toMatchObject({ ok: false, reason: 'the document changed since the agent read it' });
    expect(st().history.present.objects).toHaveLength(1);
  });

  it('sanitizes the incoming project like a file being opened, and refuses a non-project', async () => {
    const doc = await host.getDocument();
    const project = JSON.parse(JSON.stringify(doc.project)) as Record<string, unknown>;
    project.tags = [' a ', 'A', 7];
    const ok = await host.apply({ baseRevision: doc.revision, project, label: 'tag' });
    expect(ok.ok).toBe(true);
    expect(st().history.present.tags).toEqual(['a']);
    const bad = await host.apply({ baseRevision: (await host.getDocument()).revision, project: { hello: 1 }, label: 'bad' });
    expect(bad).toMatchObject({ ok: false, reason: 'File does not contain a Savig project.' });
  });

  it('lists and switches document tabs, and refuses an edit made on another tab', async () => {
    const doc = await host.getDocument();
    st().newDocumentTab();
    const tabs = await host.listDocuments!();
    expect(tabs.map((t) => t.active)).toEqual([false, true]);
    expect(tabs[0]).toMatchObject({ id: doc.documentId, name: 'Film' });
    const next = addRect(doc.project as Project, { x: 0, y: 0, width: 10, height: 10, id: 'box' }).project;
    const now = await host.getDocument();
    const r = await host.apply({ baseRevision: now.revision, project: next, label: 'add_rect box', documentId: doc.documentId });
    expect(r).toMatchObject({ ok: false, reason: 'the user switched to another document tab' });
    expect(st().history.present.objects).toEqual([]);

    const back = await host.switchDocument!(doc.documentId!);
    expect(back).toMatchObject({ name: 'Film', documentId: doc.documentId });
    expect(st().activeDocumentId).toBe(doc.documentId);
    await expect(host.switchDocument!('nope')).rejects.toThrow(/no open document/);
    st().closeDocumentTab(tabs[1].id);
  });
});

