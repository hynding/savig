// Headless video export (roadmap 20): real encodes when a system ffmpeg is present.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProject } from '@savig/engine';
import { addRect, setKeyframe } from '../index';
import { renderVideo } from './videoExport';
import { findFfmpeg } from './video';

const ffmpeg = findFfmpeg();
const hasEncoder = (name: string) => !!ffmpeg && execFileSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' }).includes(` ${name} `);

function project() {
  let p = createProject({ width: 64, height: 48, fps: 10 });
  ({ project: p } = addRect(p, { id: 'box', x: 8, y: 8, width: 20, height: 20, style: { fill: '#ff0000', stroke: 'none', strokeWidth: 0 } } as never));
  p = setKeyframe(p, { objectId: 'box', property: 'x', time: 0, value: 8 });
  p = setKeyframe(p, { objectId: 'box', property: 'x', time: 1, value: 30 });
  return p;
}

/** The first frame's top-left pixel, RGBA, decoded by ffmpeg. */
function firstPixel(bytes: Uint8Array, ext: string, decoder: string[] = []): number[] {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'savig-vt-'));
  const file = path.join(dir, `v.${ext}`);
  writeFileSync(file, bytes);
  const raw = execFileSync(ffmpeg!, ['-v', 'error', ...decoder, '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  return [...raw.subarray(0, 4)];
}

describe('renderVideo', () => {
  it('refuses bad input before touching ffmpeg', () => {
    expect(() => renderVideo(project(), { format: 'avi' as never })).toThrow(/mp4, webm, mov/);
    expect(() => renderVideo(project(), { format: 'mp4', transparent: true })).toThrow(/MP4 has no transparency/);
    expect(() => renderVideo(project(), { format: 'webm' }, null)).toThrow(/needs ffmpeg/);
  });

  it.skipIf(!hasEncoder('libvpx-vp9'))('WebM keeps alpha with transparent, and is opaque white without', () => {
    const clear = renderVideo(project(), { format: 'webm', transparent: true });
    expect(clear).toMatchObject({ frameCount: 10, fps: 10, width: 64, height: 48, codec: 'libvpx-vp9', mime: 'video/webm' });
    expect(firstPixel(clear.bytes, 'webm', ['-c:v', 'libvpx-vp9'])[3]).toBeLessThan(20);
    expect(firstPixel(renderVideo(project(), { format: 'webm' }).bytes, 'webm', ['-c:v', 'libvpx-vp9'])).toEqual([expect.any(Number), expect.any(Number), expect.any(Number), 255]);
  });

  it.skipIf(!hasEncoder('prores_ks'))('MOV is ProRes 4444 with alpha', () => {
    const r = renderVideo(project(), { format: 'mov', transparent: true });
    expect(r.mime).toBe('video/quicktime');
    expect(firstPixel(r.bytes, 'mov')[3]).toBeLessThan(20);
  });
});
