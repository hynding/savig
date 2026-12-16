// Pure unit tests for `makeAutosaveController` — no React, mirroring playback.test.ts: the real
// vanilla `@savig/editor-state` store + fake persistence/serialization ports, driving the
// controller directly.
import { vi } from 'vitest';
import { store } from '@savig/editor-state';
import { createProject } from '@savig/engine';
import type { Project } from '@savig/engine';
import { makeAutosaveController, type AutosaveDeps } from './autosave';

// Trivial "serialization": bytes are the utf-8 project name.
const enc = (name: string) => new TextEncoder().encode(name);
const serialization = {
  loadSavig: (bytes: Uint8Array) => ({
    project: createProject({ name: new TextDecoder().decode(bytes) }),
    binaries: {} as Record<string, Uint8Array>,
  }),
  saveSavig: (input: { project: Project; binaries: Record<string, Uint8Array> }) =>
    enc(input.project.meta.name),
};

const deps = (over: Partial<AutosaveDeps>): AutosaveDeps => ({
  persistence: { load: async () => null, save: () => {} },
  ...serialization,
  delayMs: 5,
  ...over,
});

beforeEach(() => store.getState().newProject());

describe('makeAutosaveController recover()', () => {
  it('applies the loaded bytes when the document is untouched', async () => {
    const c = makeAutosaveController(store, deps({ persistence: { load: async () => enc('Recovered'), save: () => {} } }));
    await c.recover();
    expect(store.getState().history.present.meta.name).toBe('Recovered');
  });

  it('does not clobber a project changed while the load was in flight', async () => {
    let resolveLoad!: (b: Uint8Array | null) => void;
    const persistence = {
      load: () => new Promise<Uint8Array | null>((r) => { resolveLoad = r; }),
      save: () => {},
    };
    const c = makeAutosaveController(store, deps({ persistence }));
    const pending = c.recover();
    // The user loads a template (or edits) before the async IndexedDB read resolves.
    store.getState().setProject(createProject({ name: 'UserLoaded' }));
    resolveLoad(enc('Stale'));
    await pending;
    expect(store.getState().history.present.meta.name).toBe('UserLoaded');
  });
});

describe('makeAutosaveController flush()', () => {
  it('saves a pending debounced change immediately and cancels the timer', () => {
    const save = vi.fn();
    const c = makeAutosaveController(store, deps({ persistence: { load: async () => null, save }, delayMs: 60_000 }));
    const unwatch = c.watch();
    const p = store.getState().history.present;
    store.getState().commit({ ...p, meta: { ...p.meta, name: 'Edited' } });
    expect(save).not.toHaveBeenCalled(); // still debouncing
    c.flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(new TextDecoder().decode(save.mock.calls[0][0] as Uint8Array)).toBe('Edited');
    c.flush(); // no pending change -> no duplicate save
    expect(save).toHaveBeenCalledTimes(1);
    unwatch();
  });

  it('saves again when the document is saved to a file, so the draft knows it is clean (roadmap 19)', () => {
    const save = vi.fn();
    const c = makeAutosaveController(store, deps({ persistence: { load: async () => null, save }, delayMs: 60_000 }));
    const unwatch = c.watch();
    store.getState().markDocumentSaved({ name: 'a.savig', path: '/d/a.savig' });
    c.flush();
    expect(save).toHaveBeenCalledTimes(1);
    unwatch();
  });
});

describe('autosave with document tabs (roadmap 18)', () => {
  const session = {
    saveSession: (docs: Array<{ project: Project }>, active: number) => enc(JSON.stringify({ names: docs.map((d) => d.project.meta.name), active })),
    loadSession: (bytes: Uint8Array) => {
      const { names, active } = JSON.parse(new TextDecoder().decode(bytes)) as { names: string[]; active: number };
      return { docs: names.map((n) => ({ project: createProject({ name: n }), binaries: {} })), active };
    },
  };
  afterEach(() => {
    while (store.getState().documentTabs.length > 1) store.getState().closeDocumentTab(store.getState().documentTabs.at(-1)!.id);
  });

  it('saves every open tab and recovers them in order with the same one in front', async () => {
    store.getState().setProject(createProject({ name: 'A' }));
    store.getState().newDocumentTab();
    store.getState().setProject(createProject({ name: 'B' }));
    const saved: Uint8Array[] = [];
    const c = makeAutosaveController(store, deps({ persistence: { load: async () => null, save: (b) => void saved.push(b) }, ...session }));
    const stop = c.watch();
    store.getState().switchDocumentTab(store.getState().documentTabs[0].id); // a tab switch saves too
    await new Promise((r) => setTimeout(r, 20));
    stop();
    const last = JSON.parse(new TextDecoder().decode(saved.at(-1)!));
    expect(last).toEqual({ names: ['A', 'B'], active: 0 });

    store.getState().closeDocumentTab(store.getState().documentTabs[1].id);
    store.getState().newProject();
    const r = makeAutosaveController(store, deps({ persistence: { load: async () => enc(JSON.stringify({ names: ['X', 'Y', 'Z'], active: 1 })), save: () => {} }, ...session }));
    await r.recover();
    const s = store.getState();
    expect(s.documentTabs).toHaveLength(3);
    expect(s.history.present.meta.name).toBe('Y');
    expect(s.documentTabs.map((t) => t.snapshot?.history.present.meta.name ?? s.history.present.meta.name)).toEqual(['X', 'Y', 'Z']);
  });
});
