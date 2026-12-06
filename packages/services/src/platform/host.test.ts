import { afterEach, describe, expect, it, vi } from 'vitest';
import { platformHost, setPlatformHost, webPlatformHost } from './host';
import type { PlatformHost } from './host';

afterEach(() => {
  setPlatformHost();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'showSaveFilePicker');
});

describe('platform host registry', () => {
  it('defaults to the web host and can be swapped and restored', () => {
    expect(platformHost()).toBe(webPlatformHost);
    const fake = { ...webPlatformHost, kind: 'desktop' } as PlatformHost;
    setPlatformHost(fake);
    expect(platformHost()).toBe(fake);
    setPlatformHost();
    expect(platformHost()).toBe(webPlatformHost);
  });
});

describe('web host', () => {
  it('reports a cancelled save picker as null', async () => {
    const abort = Object.assign(new Error('cancel'), { name: 'AbortError' });
    (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = vi.fn().mockRejectedValue(abort);
    const saved = await webPlatformHost.saveFile({ bytes: new Uint8Array([1]), suggestedName: 'a.savig', mimeType: 'application/zip', purpose: 'document' });
    expect(saved).toBeNull();
  });

  it('reports a completed save with the file name', async () => {
    const createWritable = vi.fn().mockResolvedValue({ write: vi.fn(), close: vi.fn() });
    (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = vi.fn().mockResolvedValue({ createWritable });
    const saved = await webPlatformHost.saveFile({ bytes: new Uint8Array([1]), suggestedName: 'a.svg', mimeType: 'image/svg+xml', purpose: 'export' });
    expect(saved).toEqual({ name: 'a.svg' });
  });

  it('confirms through window.confirm', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    expect(await webPlatformHost.confirm('ok?')).toBe(true);
    expect(window.confirm).toHaveBeenCalledWith('ok?');
  });
});
