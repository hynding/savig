import { afterEach, describe, expect, it, vi } from 'vitest';
import { platformHost, setPlatformHost, webPlatformHost } from '@savig/services';
import type { SavigDesktopBridge } from '@savig/services';
import { createDesktopHost, installDesktopHost, openFiltersFor, saveFiltersFor } from './desktopHost';

afterEach(() => setPlatformHost());

const fakeBridge = (): SavigDesktopBridge => ({
  platform: 'darwin',
  versions: { electron: '45.0.0', chrome: '140' },
  saveFileAs: vi.fn().mockResolvedValue({ name: 'a.savig', path: '/tmp/a.savig' }),
  openFile: vi.fn().mockResolvedValue({ name: 'b.savig', path: '/tmp/b.savig', bytes: new Uint8Array([1]) }),
  confirm: vi.fn().mockResolvedValue(true),
  saveFileTo: vi.fn().mockResolvedValue({ name: 'a.savig', path: '/tmp/a.savig' }),
  askToSaveChanges: vi.fn().mockResolvedValue('discard'),
  setDocumentState: vi.fn(),
  takePendingOpen: vi.fn().mockResolvedValue(null),
  onOpenFile: vi.fn(() => () => {}),
  onCloseRequested: vi.fn(() => () => {}),
  closeConfirmed: vi.fn(),
  setMenu: vi.fn(),
  onMenuCommand: vi.fn(() => () => {}),
  writeRecovery: vi.fn().mockResolvedValue(undefined),
  readRecovery: vi.fn().mockResolvedValue(null),
  revealFile: vi.fn(),
});

describe('dialog filters', () => {
  it('offers the file type first, then All Files', () => {
    expect(saveFiltersFor('Film.savig')).toEqual([{ name: 'Savig project', extensions: ['savig'] }, { name: 'All Files', extensions: ['*'] }]);
    expect(saveFiltersFor('noext')).toEqual([{ name: 'All Files', extensions: ['*'] }]);
    expect(saveFiltersFor('x.TGA')[0]).toEqual({ name: 'TGA', extensions: ['tga'] });
  });
  it('combines an accept list into one entry plus one per type', () => {
    expect(openFiltersFor(['.savig', '.svg'])).toEqual([
      { name: 'Supported files', extensions: ['savig', 'svg'] },
      { name: 'Savig project', extensions: ['savig'] },
      { name: 'SVG image', extensions: ['svg'] },
    ]);
    expect(openFiltersFor(['.json'])).toEqual([{ name: 'JSON', extensions: ['json'] }]);
    expect(openFiltersFor(['image/*'])).toEqual([{ name: 'All Files', extensions: ['*'] }]);
  });
});

describe('desktop host', () => {
  it('routes save, open and confirm through the bridge', async () => {
    const bridge = fakeBridge();
    const host = createDesktopHost(bridge);
    expect(host.kind).toBe('desktop');
    const bytes = new Uint8Array([9]);
    expect(await host.saveFile({ bytes, suggestedName: 'a.savig', mimeType: 'application/zip', purpose: 'document' })).toEqual({ name: 'a.savig', path: '/tmp/a.savig' });
    expect(bridge.saveFileAs).toHaveBeenCalledWith({ suggestedName: 'a.savig', filters: saveFiltersFor('a.savig'), bytes, purpose: 'document' });
    expect((await host.openFile({ accept: ['.savig'] }))?.name).toBe('b.savig');
    expect(await host.confirm('Replace?')).toBe(true);
    expect(bridge.confirm).toHaveBeenCalledWith({ message: 'Replace?', confirmLabel: 'Continue', cancelLabel: 'Cancel' });
  });

  it('saves in place when given a path, and falls back to the dialog when that write is refused', async () => {
    const bridge = fakeBridge();
    const host = createDesktopHost(bridge);
    const bytes = new Uint8Array([1]);
    await host.saveFile({ bytes, suggestedName: 'a.savig', mimeType: 'application/zip', purpose: 'document', path: '/tmp/a.savig' });
    expect(bridge.saveFileTo).toHaveBeenCalledWith({ path: '/tmp/a.savig', bytes });
    expect(bridge.saveFileAs).not.toHaveBeenCalled();
    vi.mocked(bridge.saveFileTo).mockRejectedValueOnce(new Error('denied'));
    await host.saveFile({ bytes, suggestedName: 'a.savig', mimeType: 'application/zip', purpose: 'document', path: '/tmp/a.savig' });
    expect(bridge.saveFileAs).toHaveBeenCalledOnce();
  });

  it('asks Save / Don\'t Save / Cancel through the bridge', async () => {
    const bridge = fakeBridge();
    expect(await createDesktopHost(bridge).askToSaveChanges!('Film')).toBe('discard');
    expect(bridge.askToSaveChanges).toHaveBeenCalledWith({ name: 'Film' });
  });

  it('installs only when the bridge is present', () => {
    expect(installDesktopHost({})).toBe(false);
    expect(platformHost()).toBe(webPlatformHost);
    expect(installDesktopHost({ savigDesktop: fakeBridge() })).toBe(true);
    expect(platformHost().kind).toBe('desktop');
  });
});
