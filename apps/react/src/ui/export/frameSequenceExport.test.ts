// Frame-sequence export orchestration (roadmap 17, spec 2026-12-15-frame-sequence-export).
import { describe, expect, it, vi } from 'vitest';
import { createKeyframe, createProject, createSceneObject } from '@savig/engine';
import { exportFrameSequence, withBackground, type FrameSequenceDeps } from './frameSequenceExport';

function project1s() {
  const p = createProject({ width: 100, height: 50 });
  p.meta.name = 'Clip';
  p.objects.push(createSceneObject('a', { id: 'o', tracks: { x: [createKeyframe(0, 0), createKeyframe(1, 10)] } }));
  return p;
}
function fakeDeps() {
  const calls: Array<{ bg: string | null; mime: string; q: number; w: number }> = [];
  const deps: Partial<FrameSequenceDeps> = {
    makeFrameSource: () => ({ frameSvg: (t: number) => `<svg xmlns="http://www.w3.org/2000/svg" data-t="${t}"></svg>` }),
    rasterize: vi.fn(async (_svg, w, _h, bg, mime, q) => {
      calls.push({ bg, mime, q, w });
      return new Uint8Array([1, 2, 3]);
    }),
  };
  return { deps, calls };
}

describe('exportFrameSequence', () => {
  it('PNG frames are transparent by default and named in order', async () => {
    const { deps, calls } = fakeDeps();
    const r = (await exportFrameSequence(project1s(), { format: 'png', fps: 4, width: 40 }, () => {}, new AbortController().signal, deps))!;
    expect(r.files.map((f) => f.name)).toEqual(['Clip_0001.png', 'Clip_0002.png', 'Clip_0003.png', 'Clip_0004.png']);
    expect(calls.every((c) => c.bg === null && c.mime === 'image/png' && c.w === 40)).toBe(true);
  });

  it('JPEG frames are painted white at the chosen quality; a range limits them', async () => {
    const { deps, calls } = fakeDeps();
    const r = (await exportFrameSequence(project1s(), { format: 'jpeg', fps: 4, width: 40, quality: 0.5, from: 2, to: 3 }, () => {}, new AbortController().signal, deps))!;
    expect(r.files.map((f) => f.name)).toEqual(['Clip_0002.jpg', 'Clip_0003.jpg']);
    expect(calls).toEqual([{ bg: 'white', mime: 'image/jpeg', q: 0.5, w: 40 }, { bg: 'white', mime: 'image/jpeg', q: 0.5, w: 40 }]);
  });

  it('SVG frames are the frame markup (with a background rect when not transparent); cancel gives null', async () => {
    const { deps, calls } = fakeDeps();
    const r = (await exportFrameSequence(project1s(), { format: 'svg', fps: 2, width: 40, transparent: false }, () => {}, new AbortController().signal, deps))!;
    expect(calls).toHaveLength(0);
    const text = new TextDecoder().decode(r.files[1].bytes);
    expect(text).toContain('data-t="0.5"');
    expect(text).toContain('<rect width="100%" height="100%" fill="white"/>');
    const ac = new AbortController();
    ac.abort();
    expect(await exportFrameSequence(project1s(), { format: 'png', fps: 2, width: 40 }, () => {}, ac.signal, deps)).toBeNull();
  });

  it('withBackground strips anything that could break out of the attribute', () => {
    expect(withBackground('<svg a="1"><g/></svg>', '#fff"/><script>')).toBe('<svg a="1"><rect width="100%" height="100%" fill="#fffscript"/><g/></svg>');
  });
});
