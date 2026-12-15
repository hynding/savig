// Frame-sequence export (roadmap 17, spec 2026-12-15-frame-sequence-export): one image per frame
// (PNG, JPEG or SVG), named `<stem>_0001.png` …, zipped on the web or written into a folder on the
// desktop. The plan is pure so the editor, the Node renderer and agents agree on times and names.
import { zipSync } from 'fflate';
import { computeProjectDuration } from '@savig/engine';
import type { Project } from '@savig/engine';
import { spriteSheetStem } from './spriteSheet';

export type FrameSequenceFormat = 'png' | 'jpeg' | 'svg';
export const FRAME_SEQUENCE_MAX_FPS = 120;
/** Most frames in one sequence (a minute at 60 fps). */
export const FRAME_SEQUENCE_MAX_FRAMES = 3600;
export const FRAME_SEQUENCE_MAX_WIDTH = 7680;

export interface FrameSequenceOptions {
  format: FrameSequenceFormat;
  fps: number;
  /** Raster width (PNG / JPEG); SVG frames keep the artboard size. */
  width: number;
  /** First and last frame numbers to include, 1-based and inclusive (default all). */
  from?: number;
  to?: number;
}

export interface FrameSequencePlan {
  format: FrameSequenceFormat;
  fps: number;
  width: number;
  height: number;
  /** Frames in the whole animation at this fps. */
  totalFrames: number;
  /** The frames exported: number (1-based), sample time and file name. */
  frames: Array<{ number: number; time: number; name: string }>;
  /** Folder / zip stem. */
  stem: string;
}

const EXT: Record<FrameSequenceFormat, string> = { png: 'png', jpeg: 'jpg', svg: 'svg' };

const whole = (v: number | undefined, fallback: number) => (v !== undefined && Number.isFinite(v) ? Math.round(v) : fallback);

/** `<stem>_0001.png`: numbers padded to at least 4 digits (more when the animation has more frames). */
export function frameFileName(stem: string, number: number, totalFrames: number, format: FrameSequenceFormat): string {
  const digits = Math.max(4, String(totalFrames).length);
  return `${stem}_${String(number).padStart(digits, '0')}.${EXT[format]}`;
}

/** Plan a sequence: clamp fps (1..120) and width (16..7680), choose the frame range, name the files.
 *  Throws when the range is empty or over FRAME_SEQUENCE_MAX_FRAMES. */
export function planFrameSequence(project: Project, opts: FrameSequenceOptions): FrameSequencePlan {
  if (!EXT[opts.format]) throw new Error(`Unknown frame format "${String(opts.format)}" (png, jpeg or svg).`);
  const fps = Math.max(1, Math.min(FRAME_SEQUENCE_MAX_FPS, whole(opts.fps, project.meta.fps)));
  const width = opts.format === 'svg' ? project.meta.width : Math.max(16, Math.min(FRAME_SEQUENCE_MAX_WIDTH, whole(opts.width, project.meta.width)));
  const height = opts.format === 'svg' ? project.meta.height : Math.max(1, Math.round((width * project.meta.height) / project.meta.width));
  const duration = computeProjectDuration(project);
  const totalFrames = duration > 0 ? Math.max(1, Math.round(duration * fps)) : 1;
  const from = Math.max(1, whole(opts.from, 1));
  const to = Math.min(totalFrames, whole(opts.to, totalFrames));
  if (to < from) throw new Error(`No frames in ${from}..${to} (the animation has ${totalFrames} at ${fps} fps).`);
  const count = to - from + 1;
  if (count > FRAME_SEQUENCE_MAX_FRAMES) {
    throw new Error(`A frame sequence holds at most ${FRAME_SEQUENCE_MAX_FRAMES} frames (${count} requested): lower the fps or pick a range.`);
  }
  const stem = spriteSheetStem(project.meta.name);
  const frames = Array.from({ length: count }, (_, k) => {
    const number = from + k;
    return { number, time: (number - 1) / fps, name: frameFileName(stem, number, totalFrames, opts.format) };
  });
  return { format: opts.format, fps, width, height, totalFrames, frames, stem };
}

/** A zip of the frames inside a `<stem>/` folder. Images are stored, not deflated (already compressed). */
export function zipFrameSequence(stem: string, files: ReadonlyArray<{ name: string; bytes: Uint8Array }>, format: FrameSequenceFormat): Uint8Array {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const f of files) entries[`${stem}/${f.name}`] = [f.bytes, { level: format === 'svg' ? 6 : 0 }];
  return zipSync(entries);
}
