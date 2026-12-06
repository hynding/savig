import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '@savig/engine';
import { saveSavig, setPlatformHost } from '@savig/services';
import type { DesktopOpenedFile, SavigDesktopBridge } from '@savig/services';
import { useEditor } from './store/store';
import { createDesktopHost } from './desktopHost';
import { startDesktopIntegration } from './desktopIntegration';

const flush = () => new Promise((r) => setTimeout(r, 0));

function makeBridge() {
  let openListener: ((f: DesktopOpenedFile) => void) | null = null;
  let closeListener: (() => void) | null = null;
  const bridge: SavigDesktopBridge = {
    platform: 'darwin',
    versions: { electron: '45', chrome: '140' },
    saveFileAs: vi.fn().mockResolvedValue({ name: 'New.savig', path: '/d/New.savig' }),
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
  };
  return { bridge, open: (f: DesktopOpenedFile) => openListener?.(f), requestClose: () => closeListener?.() };
}

const savigFile = (name: string): DesktopOpenedFile => ({
  name: `${name}.savig`,
  path: `/d/${name}.savig`,
  bytes: saveSavig({ project: createProject({ name }), binaries: {} }),
});

let stop: (() => void) | null = null;
beforeEach(() => useEditor.getState().newProject());
afterEach(() => {
  stop?.();
  stop = null;
  setPlatformHost();
});

describe('desktop integration', () => {
  it('reports unsaved changes and the document path to the window', () => {
    const { bridge } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge);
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
    stop = startDesktopIntegration(bridge);
    await flush();
    expect(useEditor.getState().history.present.meta.name).toBe('Launched');
    expect(useEditor.getState().documentFile).toEqual({ name: 'Launched.savig', path: '/d/Launched.savig' });
    expect(bridge.askToSaveChanges).not.toHaveBeenCalled();
  });

  it('offers to save before a later open replaces unsaved work; Cancel keeps it', async () => {
    const { bridge, open } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge);
    useEditor.getState().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
    const before = useEditor.getState().history.present;
    open(savigFile('Other'));
    await flush();
    expect(bridge.askToSaveChanges).toHaveBeenCalledOnce();
    expect(useEditor.getState().history.present).toBe(before);

    vi.mocked(bridge.askToSaveChanges).mockResolvedValue('discard');
    open(savigFile('Other'));
    await flush();
    expect(useEditor.getState().history.present.meta.name).toBe('Other');
  });

  it('close: Save writes the file then confirms the close; Cancel does not', async () => {
    const { bridge, requestClose } = makeBridge();
    setPlatformHost(createDesktopHost(bridge));
    stop = startDesktopIntegration(bridge);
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
    stop = startDesktopIntegration(bridge);
    requestClose();
    await flush();
    expect(bridge.askToSaveChanges).not.toHaveBeenCalled();
    expect(bridge.closeConfirmed).toHaveBeenCalledOnce();
  });
});
