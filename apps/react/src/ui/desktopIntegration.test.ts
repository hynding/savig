import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '@savig/engine';
import { loadSavig, loadSavigSession, saveSavig, saveSavigSession, setPlatformHost } from '@savig/services';
import { makeAutosaveController } from '@savig/ui-core';
import type { DesktopOpenedFile, SavigDesktopBridge } from '@savig/services';
import { useEditor } from './store/store';
import { createDesktopHost, createDiskAutosave } from './desktopHost';
import { selectDocumentDirty } from '@savig/editor-state';
import { startDesktopIntegration } from './desktopIntegration';

const flush = () => new Promise((r) => setTimeout(r, 0));

function makeBridge() {
  let openListener: ((f: DesktopOpenedFile) => void) | null = null;
  let closeListener: (() => void) | null = null;
  const bridge: SavigDesktopBridge = {
    platform: 'darwin',
    versions: { electron: '45', chrome: '140' },
    saveFileAs: vi.fn().mockResolvedValue({ name: 'New.savig', path: '/d/New.savig' }),
    saveFilesToFolder: vi.fn().mockResolvedValue(null),
    saveFileTo: vi.fn().mockResolvedValue({ name: 'Film.savig', path: '/d/Film.savig' }),
    openFile: vi.fn().mockResolvedValue(null),
    confirm: vi.fn().mockResolvedValue(true),
    askToSaveChanges: vi.fn().mockResolvedValue('cancel'),
    setDocumentState: vi.fn(),
    takePendingOpen: vi.fn().mockResolvedValue(null),
    onOpenFile: vi.fn((l) => { openListener = l; return () => { openListener = null; }; }),
    onCloseRequested: vi.fn((l) => { closeListener = l; return () => { closeListener = null; }; }),
    closeConfirmed: vi.fn(),
    setMenu: vi.fn(),
    onMenuCommand: vi.fn(() => () => {}),
    onAgentRequest: vi.fn(() => () => {}),
    writeRecovery: vi.fn().mockResolvedValue(undefined),
    readRecovery: vi.fn().mockResolvedValue(null),
    revealFile: vi.fn(),
    ffmpeg: {
      info: vi.fn().mockResolvedValue({ available: false, h264: null, vp9: false, aac: false, opus: false }),
      open: vi.fn().mockResolvedValue('job1'),
      write: vi.fn().mockResolvedValue(undefined),
      exec: vi.fn().mockResolvedValue(undefined),
      read: vi.fn().mockResolvedValue(new Uint8Array([7])),
      remove: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      onProgress: vi.fn(() => () => {}),
    },
  };
  return { bridge, open: (f: DesktopOpenedFile) => openListener?.(f), requestClose: () => closeListener?.() };
}

const savigFile = (name: string): DesktopOpenedFile => ({
  name: `${name}.savig`,
  path: `/d/${name}.savig`,
  bytes: saveSavig({ project: createProject({ name }), binaries: {} }),
});

let stop: (() => void) | null = null;
beforeEach(() => {
  const s = useEditor.getState();
  while (useEditor.getState().documentTabs.length > 1) s.closeDocumentTab(useEditor.getState().documentTabs.at(-1)!.id);
  useEditor.getState().newProject();
});
afterEach(() => {
  stop?.();
  stop = null;
  setPlatformHost();
});

describe('desktop integration', () => {
  it('reports unsaved changes and the document path to the window', () => {
    const { bridge } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge, () => Promise.resolve());
    expect(bridge.setDocumentState).toHaveBeenLastCalledWith({ dirty: false });
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    expect(bridge.setDocumentState).toHaveBeenLastCalledWith({ dirty: true });
    useEditor.getState().markDocumentSaved({ name: 'Film.savig', path: '/d/Film.savig' });
    expect(bridge.setDocumentState).toHaveBeenLastCalledWith({ dirty: false, path: '/d/Film.savig' });
  });

  it('opens a launch file without asking', async () => {
    const { bridge } = makeBridge();
    vi.mocked(bridge.takePendingOpen).mockResolvedValue(savigFile('Launched'));
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge, () => Promise.resolve());
    await flush();
    expect(useEditor.getState().history.present.meta.name).toBe('Launched');
    expect(useEditor.getState().documentFile).toMatchObject({ name: 'Launched.savig', path: '/d/Launched.savig', format: '13.15.0' });
    expect(bridge.askToSaveChanges).not.toHaveBeenCalled();
  });

  it('a later open goes into its own tab without asking; the unsaved work stays in its tab', async () => {
    const { bridge, open } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge, () => Promise.resolve());
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    const before = useEditor.getState().history.present;
    open(savigFile('Other'));
    await flush();
    expect(bridge.askToSaveChanges).not.toHaveBeenCalled();
    expect(useEditor.getState().history.present.meta.name).toBe('Other');
    expect(useEditor.getState().documentTabs[0].snapshot?.history.present).toBe(before);
  });

  it('close asks about every tab with unsaved changes, bringing each forward', async () => {
    const { bridge, requestClose, open } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge, () => Promise.resolve());
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    open(savigFile('Other'));
    await flush();
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    vi.mocked(bridge.askToSaveChanges).mockResolvedValue('discard');
    requestClose();
    await flush();
    await flush();
    expect(bridge.askToSaveChanges).toHaveBeenCalledTimes(2);
    expect(bridge.closeConfirmed).toHaveBeenCalledOnce();
  });

  it('close: Save writes the file then confirms the close; Cancel does not', async () => {
    const { bridge, requestClose } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge, () => Promise.resolve());
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    requestClose();
    await flush();
    expect(bridge.closeConfirmed).not.toHaveBeenCalled();

    vi.mocked(bridge.askToSaveChanges).mockResolvedValue('save');
    requestClose();
    await flush();
    await flush();
    expect(bridge.saveFileAs).toHaveBeenCalledOnce(); // never saved: Save asks where
    expect(bridge.closeConfirmed).toHaveBeenCalledOnce();
  });

  it('close with no unsaved changes confirms straight away', async () => {
    const { bridge, requestClose } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge, () => Promise.resolve());
    requestClose();
    await flush();
    expect(bridge.askToSaveChanges).not.toHaveBeenCalled();
    expect(bridge.closeConfirmed).toHaveBeenCalledOnce();
  });
});

describe('disk recovery', () => {
  it('a recovered draft of a file comes back attached to it, unsaved if it was', async () => {
    const { bridge } = makeBridge();
    const store = createDiskAutosave(bridge);
    vi.mocked(bridge.readRecovery).mockResolvedValue({ bytes: new Uint8Array([1]), file: { name: 'Film.savig', path: '/d/Film.savig' }, dirty: true });
    expect(await store.load()).toEqual(new Uint8Array([1]));
    useEditor.getState().setProject(createProject({ name: 'Film' }));
    store.recovered!();
    expect(useEditor.getState().documentFile).toEqual({ name: 'Film.savig', path: '/d/Film.savig' });
    expect(selectDocumentDirty(useEditor.getState())).toBe(true);
  });

  it('a clean draft reopens its file with no unsaved changes', async () => {
    const { bridge } = makeBridge();
    const store = createDiskAutosave(bridge);
    vi.mocked(bridge.readRecovery).mockResolvedValue({ bytes: new Uint8Array([1]), file: { name: 'Film.savig', path: '/d/Film.savig' }, dirty: false });
    await store.load();
    useEditor.getState().setProject(createProject({ name: 'Film' }));
    store.recovered!();
    expect(selectDocumentDirty(useEditor.getState())).toBe(false);
  });

  it('writes the draft with the document file and unsaved state', async () => {
    const { bridge } = makeBridge();
    useEditor.getState().markDocumentSaved({ name: 'Film.savig', path: '/d/Film.savig' });
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    await createDiskAutosave(bridge).save(new Uint8Array([7]));
    expect(bridge.writeRecovery).toHaveBeenCalledWith({ bytes: new Uint8Array([7]), file: { name: 'Film.savig', path: '/d/Film.savig' }, dirty: true });
  });

  it('every tab of the last session comes back with its own file link (roadmap 19)', async () => {
    const { bridge } = makeBridge();
    // Session: a saved "Film" in the background and an edited "Poster" in front, plus an Untitled.
    useEditor.getState().setProject(createProject({ name: 'Film' }), {}, { name: 'Film.savig', path: '/d/Film.savig' });
    useEditor.getState().openDocumentTab(createProject({ name: 'Poster' }), {}, { name: 'Poster.savig', path: '/d/Poster.savig' });
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    useEditor.getState().newDocumentTab();
    useEditor.getState().switchDocumentTab(useEditor.getState().documentTabs[1].id);
    const writer = createDiskAutosave(bridge);
    const s0 = useEditor.getState();
    const docs = s0.documentTabs.map((t) => (t.snapshot ? { project: t.snapshot.history.present, binaries: t.snapshot.binaries } : { project: s0.history.present, binaries: s0.binaries }));
    await writer.save(saveSavigSession(docs, 1));
    const written = vi.mocked(bridge.writeRecovery).mock.calls[0][0];
    expect(written.docs).toEqual([
      { file: { name: 'Film.savig', path: '/d/Film.savig' }, dirty: false },
      { file: { name: 'Poster.savig', path: '/d/Poster.savig' }, dirty: true },
      { dirty: false }, // an untouched Untitled
    ]);

    // Next launch: a fresh editor recovers the draft.
    while (useEditor.getState().documentTabs.length > 1) useEditor.getState().closeDocumentTab(useEditor.getState().documentTabs.at(-1)!.id);
    useEditor.getState().newProject();
    vi.mocked(bridge.readRecovery).mockResolvedValue(written);
    const reader = createDiskAutosave(bridge);
    const ctrl = makeAutosaveController(useEditor, { persistence: reader, loadSavig, saveSavig, saveSession: saveSavigSession, loadSession: loadSavigSession, delayMs: 10 });
    await ctrl.recover();
    const s = useEditor.getState();
    expect(s.documentTabs).toHaveLength(3);
    expect(s.history.present.meta.name).toBe('Poster');
    expect(s.documentFile).toEqual({ name: 'Poster.savig', path: '/d/Poster.savig' });
    expect(selectDocumentDirty(s)).toBe(true);
    const film = s.documentTabs[0].snapshot!;
    expect(film.history.present.meta.name).toBe('Film');
    expect(film.documentFile).toEqual({ name: 'Film.savig', path: '/d/Film.savig' });
    expect(film.history.present).toBe(film.savedProject); // clean
    expect(s.documentTabs[2].snapshot!.documentFile).toBeNull();
  });

  it('a launch file waits for recovery and opens beside the recovered draft', async () => {
    const { bridge } = makeBridge();
    let finishRecovery: () => void = () => {};
    const recovered = new Promise<void>((r) => { finishRecovery = r; });
    vi.mocked(bridge.takePendingOpen).mockResolvedValue(savigFile('Launched'));
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge, () => recovered);
    await flush();
    expect(bridge.takePendingOpen).not.toHaveBeenCalled();
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 }); // the recovered, unsaved draft
    finishRecovery();
    await flush();
    await flush();
    expect(bridge.askToSaveChanges).not.toHaveBeenCalled();
    expect(useEditor.getState().history.present.meta.name).toBe('Launched');
    expect(useEditor.getState().documentTabs).toHaveLength(2); // the recovered draft keeps its tab
  });
});
