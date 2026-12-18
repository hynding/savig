import { afterEach, describe, expect, it, vi } from 'vitest';
import { platformHost, setPlatformHost, webPlatformHost } from '@savig/services';
import type { SavigDesktopBridge } from '@savig/services';
import { createDesktopHost, createNativeFfmpeg, installDesktopHost, openFiltersFor, saveFiltersFor } from './desktopHost';

afterEach(() => setPlatformHost());

const fakeBridge = (): SavigDesktopBridge => ({
  platform: 'darwin',
  versions: { electron: '45.0.0', chrome: '140' },
  saveFileAs: vi.fn().mockResolvedValue({ name: 'a.savig', path: '/tmp/a.savig' }),
  saveFilesToFolder: vi.fn().mockResolvedValue({ name: 'frames', path: '/tmp/frames' }),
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

  it('saves a folder of files through the bridge (frame sequences)', async () => {
    const bridge = fakeBridge();
    const files = [{ name: 'f_0001.png', bytes: new Uint8Array([1]) }];
    expect(await createDesktopHost(bridge).saveFolder!({ folderName: 'f', files })).toEqual({ name: 'frames', path: '/tmp/frames' });
    expect(bridge.saveFilesToFolder).toHaveBeenCalledWith({ folderName: 'f', files });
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

describe('native ffmpeg', () => {
  const info = (over: object) => ({ available: true, h264: 'h264_videotoolbox', vp9: true, aac: true, opus: true, ...over });

  it('offers a native session only when ffmpeg has H.264 and AAC', async () => {
    const bridge = fakeBridge();
    (bridge.ffmpeg.info as ReturnType<typeof vi.fn>).mockResolvedValue(info({ h264: null }));
    expect(await createDesktopHost(bridge).createFfmpeg!()).toBeNull();
    expect(await createDesktopHost(bridge).nativeVideoEncoder!()).toBeNull();
    (bridge.ffmpeg.info as ReturnType<typeof vi.fn>).mockResolvedValue(info({}));
    const host = createDesktopHost(bridge);
    expect(await host.nativeVideoEncoder!()).toEqual({ h264Label: 'H.264 (VideoToolbox)', webm: true, mov: false });
    const session = await host.createFfmpeg!();
    expect(session?.h264Encoder).toBe('h264_videotoolbox');
    expect(session?.native).toBe(true);
    expect(bridge.ffmpeg.info).toHaveBeenCalledTimes(3); // probed once per host
  });

  it('WebM needs VP9 and Opus', async () => {
    const bridge = fakeBridge();
    (bridge.ffmpeg.info as ReturnType<typeof vi.fn>).mockResolvedValue(info({ opus: false }));
    expect(await createDesktopHost(bridge).nativeVideoEncoder!()).toMatchObject({ webm: false });
  });

  it('a failing probe falls back to the in-browser encoder', async () => {
    const bridge = fakeBridge();
    (bridge.ffmpeg.info as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
    expect(await createDesktopHost(bridge).createFfmpeg!()).toBeNull();
  });

  it('maps the session onto one job and reports frame progress', async () => {
    const bridge = fakeBridge();
    let progress: ((job: string, frame: number) => void) | null = null;
    (bridge.ffmpeg.onProgress as ReturnType<typeof vi.fn>).mockImplementation((l) => {
      progress = l;
      return () => {
        progress = null;
      };
    });
    (bridge.ffmpeg.exec as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      progress?.('other', 99);
      progress?.('job1', 5);
    });
    const session = await createNativeFfmpeg(bridge, 'h264_mf');
    await session.writeFile('frame00000.jpg', new Uint8Array([1]));
    const seen: number[] = [];
    await session.exec(['-framerate', '10', '-i', 'frame%05d.jpg', '-frames:v', '10', 'seg_000.mp4'], (p) => seen.push(p));
    expect(seen).toEqual([0.5]);
    expect(progress).toBeNull(); // unsubscribed after the exec
    expect(await session.readFile('out.mp4')).toEqual(new Uint8Array([7]));
    await session.deleteFile('frame00000.jpg');
    session.terminate();
    session.terminate();
    expect(bridge.ffmpeg.write).toHaveBeenCalledWith('job1', 'frame00000.jpg', new Uint8Array([1]));
    expect(bridge.ffmpeg.remove).toHaveBeenCalledWith('job1', 'frame00000.jpg');
    expect(bridge.ffmpeg.close).toHaveBeenCalledOnce();
  });
});
