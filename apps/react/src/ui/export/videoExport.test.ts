import { describe, expect, it, vi } from 'vitest';
import { createProject, createSceneObject, createKeyframe } from '@savig/engine';
import { segmentEncodeArgs, concatMuxArgs, concatListText, setPlatformHost, singlePassArgs, singlePassMuxArgs, webPlatformHost } from '@savig/services';
import { exportVideo, type VideoExportDeps, type VideoPhase } from './videoExport';

const svgAsset = {
  id: 'a', kind: 'svg' as const, name: 'box', viewBox: '0 0 10 10', width: 10, height: 10,
  normalizedContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
};

/** 3s project at the test fps of 2 -> 6 frames -> segments of 4,2 (SEGMENT_SECONDS=2). */
function projectWith3s() {
  const obj = createSceneObject('a', { id: 'o1', tracks: { x: [createKeyframe(0, 0), createKeyframe(3, 10)] } });
  return { ...createProject(), assets: [svgAsset], objects: [obj] };
}

function fakeDeps() {
  const calls: { execs: string[][]; writes: string[]; deletes: string[]; makeFfmpeg: number } = { execs: [], writes: [], deletes: [], makeFfmpeg: 0 };
  const ffmpeg = {
    writeFile: vi.fn(async (name: string) => {
      calls.writes.push(name);
    }),
    exec: vi.fn(async (args: string[], onProgress?: (p: number) => void) => {
      calls.execs.push(args);
      onProgress?.(1);
    }),
    readFile: vi.fn(async () => new Uint8Array([1, 2, 3, 4])),
    deleteFile: vi.fn(async (name: string) => {
      calls.deletes.push(name);
    }),
    terminate: vi.fn(),
  };
  const deps: Partial<VideoExportDeps> = {
    makeFfmpeg: async () => {
      calls.makeFfmpeg++;
      return ffmpeg;
    },
    makeFrameSource: () => ({ frameSvg: (t: number) => `<svg data-t="${t}"/>` }),
    rasterize: vi.fn(async () => new Blob([new Uint8Array([9])], { type: 'image/jpeg' })),
    renderMix: vi.fn(async () => ({ channels: [new Float32Array([0])], sampleRate: 44100 })),
  };
  return { calls, ffmpeg, deps };
}

const opts = { format: 'mp4' as const, fps: 2, width: 100 };

describe('exportVideo', () => {
  it('asks the frame source to burn in captions only when the option is on (roadmap 19)', async () => {
    for (const captions of [undefined, true]) {
      const { deps } = fakeDeps();
      const makeFrameSource = vi.fn(() => ({ frameSvg: (t: number) => `<svg data-t="${t}"/>` }));
      await exportVideo(projectWith3s(), {}, { ...opts, captions }, () => {}, new AbortController().signal, { ...deps, makeFrameSource });
      expect(makeFrameSource).toHaveBeenCalledWith(expect.anything(), { captions: captions === true });
    }
  });

  it('a native session with an OS H.264 encoder gets that encoder, sized to the output', async () => {
    const { calls, deps, ffmpeg } = fakeDeps();
    const native = { ...ffmpeg, h264Encoder: 'h264_videotoolbox' as const };
    await exportVideo(projectWith3s(), {}, opts, () => {}, new AbortController().signal, { ...deps, makeFfmpeg: async () => native });
    const meta = createProject().meta;
    const height = 2 * Math.floor(Math.round((100 * meta.height) / meta.width) / 2);
    const spec = { format: 'mp4' as const, fps: 2, frameCount: 6, hasAudio: true, h264Encoder: 'h264_videotoolbox' as const, width: 100, height };
    expect(calls.execs[0]).toEqual(segmentEncodeArgs(spec, { index: 0, frames: 4 }));
    expect(calls.execs[0]).toContain('h264_videotoolbox');
  });

  it('uses the platform host\'s native encoder by default', async () => {
    const { calls, deps, ffmpeg } = fakeDeps();
    const createFfmpeg = vi.fn(async () => ffmpeg);
    setPlatformHost({ ...webPlatformHost, createFfmpeg });
    try {
      const rest = { ...deps };
      delete rest.makeFfmpeg;
      await exportVideo(projectWith3s(), {}, opts, () => {}, new AbortController().signal, rest);
      expect(createFfmpeg).toHaveBeenCalledOnce();
      expect(calls.execs).toHaveLength(3);
    } finally {
      setPlatformHost();
    }
  });

  it('runs frames -> audio -> per-segment encode (deleting each segment) -> concat mux -> result', async () => {
    const { calls, deps } = fakeDeps();
    const phases: VideoPhase[] = [];
    const result = await exportVideo(projectWith3s(), {}, opts, (phase) => {
      if (phases.at(-1) !== phase) phases.push(phase);
    }, new AbortController().signal, deps);

    // Wall-clock order: audio renders first (one offline pass), then frames/encode interleave
    // per segment, then finalize. Assert the truthful shape, not a fake linear sequence.
    expect(phases[0]).toBe('audio');
    expect(phases).toContain('frames');
    expect(phases).toContain('encode');
    expect(phases.at(-1)).toBe('finalize');
    const spec = { format: 'mp4' as const, fps: 2, frameCount: 6, hasAudio: true };
    // Two segments (4 + 2 frames) with the exact shared argv, then the exact mux argv.
    expect(calls.execs).toEqual([
      segmentEncodeArgs(spec, { index: 0, frames: 4 }),
      segmentEncodeArgs(spec, { index: 1, frames: 2 }),
      concatMuxArgs(spec),
    ]);
    // Every segment's frames were deleted before the next segment ran.
    expect(calls.deletes.filter((n) => n.startsWith('frame'))).toHaveLength(6);
    expect(calls.writes).toContain('mix.wav');
    expect(calls.writes).toContain('list.txt');
    expect(result).toEqual({ bytes: new Uint8Array([1, 2, 3, 4]), filename: `${createProject().meta.name}.mp4`, mime: 'video/mp4' });
  });

  it('writes the concat list with the shared concatListText', async () => {
    const { calls, deps, ffmpeg } = fakeDeps();
    const listBodies: string[] = [];
    (ffmpeg.writeFile as ReturnType<typeof vi.fn>).mockImplementation(async (name: string, data: Uint8Array) => {
      calls.writes.push(name);
      if (name === 'list.txt') listBodies.push(new TextDecoder().decode(data));
    });
    await exportVideo(projectWith3s(), {}, opts, () => {}, new AbortController().signal, deps);
    expect(listBodies).toEqual([concatListText({ format: 'mp4', fps: 2, frameCount: 6, hasAudio: true })]);
  });

  it('no-audio project: renderMix null -> hasAudio false argv, no mix.wav write', async () => {
    const { calls, deps } = fakeDeps();
    (deps.renderMix as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    await exportVideo(projectWith3s(), {}, opts, () => {}, new AbortController().signal, deps);
    expect(calls.writes).not.toContain('mix.wav');
    expect(calls.execs.at(-1)).toEqual(concatMuxArgs({ format: 'mp4', fps: 2, frameCount: 6, hasAudio: false }));
  });

  it('cancel during the frame phase: resolves null, terminates ffmpeg, never saves', async () => {
    const { deps, ffmpeg } = fakeDeps();
    const abort = new AbortController();
    (deps.rasterize as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      abort.abort(); // cancel fires mid-frame-loop
      return new Blob([new Uint8Array([9])], { type: 'image/jpeg' });
    });
    const result = await exportVideo(projectWith3s(), {}, opts, () => {}, abort.signal, deps);
    expect(result).toBeNull();
    expect(ffmpeg.terminate).toHaveBeenCalled();
    expect(ffmpeg.exec).not.toHaveBeenCalled();
  });

  it('cancel mid-exec: abort triggers ffmpeg.terminate(), which kills the pending exec (spec §8)', async () => {
    const { deps, ffmpeg } = fakeDeps();
    const abort = new AbortController();
    // exec() hangs until terminate() is called; terminate() then rejects the pending exec with
    // @ffmpeg/ffmpeg's real ERROR_TERMINATED shape — a plain string, not an Error.
    let rejectExec!: (reason: unknown) => void;
    (ffmpeg.exec as ReturnType<typeof vi.fn>).mockImplementation(() => {
      const pending = new Promise((_res, rej) => { rejectExec = rej; });
      abort.abort(); // cancel fires while this exec is in flight (segment encode)
      return pending;
    });
    (ffmpeg.terminate as ReturnType<typeof vi.fn>).mockImplementation(() => {
      rejectExec?.('called FFmpeg.terminate()');
    });
    const result = await exportVideo(projectWith3s(), {}, opts, () => {}, abort.signal, deps);
    expect(result).toBeNull();
    expect(ffmpeg.terminate).toHaveBeenCalled();
  });

  it('a 0-duration project throws "nothing to export"', async () => {
    const { deps } = fakeDeps();
    await expect(
      exportVideo(createProject(), {}, opts, () => {}, new AbortController().signal, deps),
    ).rejects.toThrow(/nothing to export/i);
  });

  it('webm with audio routes SINGLE-PASS video-only encode (ruling) THEN a vp9-free stream-copy mux exec — never mixes audio into the vp9 exec itself', async () => {
    const { calls, deps } = fakeDeps();
    await exportVideo(projectWith3s(), {}, { ...opts, format: 'webm' }, () => {}, new AbortController().signal, deps);
    const spec = { format: 'webm' as const, fps: 2, frameCount: 6, hasAudio: true };
    expect(calls.execs).toEqual([singlePassArgs(spec), singlePassMuxArgs(spec)]);
    expect(calls.writes).not.toContain('list.txt');
    expect(calls.writes.filter((n) => n.startsWith('frame'))).toHaveLength(6); // global 0..5
  });

  it('webm without audio: ONE exec only (no second mux pass needed), straight to out.webm', async () => {
    const { calls, deps } = fakeDeps();
    (deps.renderMix as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    await exportVideo(projectWith3s(), {}, { ...opts, format: 'webm' }, () => {}, new AbortController().signal, deps);
    const spec = { format: 'webm' as const, fps: 2, frameCount: 6, hasAudio: false };
    expect(calls.execs).toEqual([singlePassArgs(spec)]);
  });

  it('webm beyond WEBM_MAX_FRAMES throws the capped-export error before any ffmpeg work', async () => {
    const { calls, deps } = fakeDeps();
    const longOpts = { format: 'webm' as const, fps: 60, width: 100 };
    const obj = createSceneObject('a', { id: 'o1', tracks: { x: [createKeyframe(0, 0), createKeyframe(31, 10)] } }); // 31s x 60fps = 1860 > 1800
    const longProject = { ...createProject(), assets: [svgAsset], objects: [obj] };
    await expect(
      exportVideo(longProject, {}, longOpts, () => {}, new AbortController().signal, deps),
    ).rejects.toThrow(/capped at 1800 frames/i);
    expect(calls.execs).toHaveLength(0);
    expect(calls.writes).toHaveLength(0); // no mix.wav, no frames — the cap fires FIRST
    expect(calls.makeFfmpeg).toBe(0); // the wasm core is never even loaded
  });

  it('a native encoder writes long WebM through the segmented pipeline, uncapped', async () => {
    const { calls, deps, ffmpeg } = fakeDeps();
    const obj = createSceneObject('a', { id: 'o1', tracks: { x: [createKeyframe(0, 0), createKeyframe(31, 10)] } });
    const longProject = { ...createProject(), assets: [svgAsset], objects: [obj] };
    const native = { ...ffmpeg, native: true, h264Encoder: 'h264_mf' as const };
    const result = await exportVideo(longProject, {}, { format: 'webm', fps: 60, width: 100 }, () => {}, new AbortController().signal, {
      ...deps,
      makeFfmpeg: async () => native,
      nativeEncoder: async () => ({ h264Label: 'H.264 (Media Foundation)', webm: true }),
    });
    expect(result?.mime).toBe('video/webm');
    const segments = calls.execs.filter((a) => a.includes('-frames:v'));
    expect(segments.length).toBe(16); // 1860 frames in 2 s segments of 120
    expect(segments[0]).toContain('libvpx-vp9');
    expect(segments[0]).not.toContain('-threads'); // native VP9 keeps its multithreading
    expect(calls.execs.at(-1)).toContain('list.txt');
  });

  it('if the native encoder cannot start, the WebM cap applies to the in-browser one', async () => {
    const { deps } = fakeDeps();
    const obj = createSceneObject('a', { id: 'o1', tracks: { x: [createKeyframe(0, 0), createKeyframe(31, 10)] } });
    const longProject = { ...createProject(), assets: [svgAsset], objects: [obj] };
    await expect(
      exportVideo(longProject, {}, { format: 'webm', fps: 60, width: 100 }, () => {}, new AbortController().signal, {
        ...deps,
        nativeEncoder: async () => ({ h264Label: 'x', webm: true }),
      }),
    ).rejects.toThrow(/capped at 1800 frames/i);
  });

  it('progress is monotonically non-decreasing across the whole run', async () => {
    const { deps } = fakeDeps();
    const fractions: number[] = [];
    await exportVideo(projectWith3s(), {}, opts, (_phase, f) => fractions.push(f), new AbortController().signal, deps);
    for (let i = 1; i < fractions.length; i++) expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1]);
    expect(fractions.at(-1)).toBe(1);
  });

  it('transparent MOV: PNG frames on a transparent background, ProRes 4444, QuickTime result (roadmap 20)', async () => {
    const { calls, deps, ffmpeg } = fakeDeps();
    const native = { ...ffmpeg, native: true, h264Encoder: 'h264_videotoolbox' as const };
    const result = await exportVideo(projectWith3s(), {}, { format: 'mov', fps: 2, width: 100, transparent: true }, () => {}, new AbortController().signal, {
      ...deps,
      makeFfmpeg: async () => native,
      nativeEncoder: async () => ({ h264Label: 'H.264 (VideoToolbox)', webm: true, mov: true }),
    });
    expect(result).toMatchObject({ filename: expect.stringMatching(/\.mov$/), mime: 'video/quicktime' });
    expect(calls.writes.filter((n) => n.startsWith('frame')).every((n) => n.endsWith('.png'))).toBe(true);
    expect((deps.rasterize as ReturnType<typeof vi.fn>).mock.calls.every((c) => c[3] === 'transparent')).toBe(true);
    const seg = calls.execs.find((a) => a.includes('-frames:v'))!;
    expect(seg).toEqual(expect.arrayContaining(['frame%05d.png', 'prores_ks', 'yuva444p10le']));
    expect(calls.deletes.every((n) => n.endsWith('.png'))).toBe(true);
  });

  it('transparent is ignored for MP4: JPEG frames on white, as before', async () => {
    const { calls, deps } = fakeDeps();
    await exportVideo(projectWith3s(), {}, { ...opts, transparent: true }, () => {}, new AbortController().signal, deps);
    expect(calls.writes.filter((n) => n.startsWith('frame')).every((n) => n.endsWith('.jpg'))).toBe(true);
    expect((deps.rasterize as ReturnType<typeof vi.fn>).mock.calls[0][3]).toBe('white');
  });
});
