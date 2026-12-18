/** Pure ffmpeg argv builders for browser video export (spec §6). Deliberately in services so a
 *  future backend/native path (M10, spec §11) drives the SAME invocations. All codec strings
 *  are spec-verbatim — change the spec first, then this file. */
export const SEGMENT_SECONDS = 2;
/** 'mov' is QuickTime ProRes (roadmap 20): 4444 with alpha, or 422 HQ without. */
export type VideoFormat = 'mp4' | 'webm' | 'mov';
/** H.264 encoders the exporter knows how to drive. `libx264` is ffmpeg.wasm's (and any GPL
 *  ffmpeg's); the desktop app ships an LGPL ffmpeg without it and uses the OS encoder instead:
 *  VideoToolbox on macOS, Media Foundation on Windows, or Cisco's openh264 where present. */
export type H264Encoder = 'libx264' | 'h264_videotoolbox' | 'h264_mf' | 'libopenh264';
export const H264_ENCODER_PREFERENCE: readonly H264Encoder[] = ['libx264', 'h264_videotoolbox', 'h264_mf', 'libopenh264'];

export interface VideoArgsSpec {
  format: VideoFormat;
  fps: number;
  frameCount: number;
  hasAudio: boolean;
  /** MP4 encoder. Absent = libx264 (parity with the in-browser encoder). */
  h264Encoder?: H264Encoder;
  /** A native ffmpeg (desktop): VP9 drops the single-thread pins the wasm core needs. */
  native?: boolean;
  /** Output size, used to pick a bitrate for encoders without a quality (CRF) mode. */
  width?: number;
  height?: number;
  /** Transparent video (roadmap 20): PNG frames in, VP9 with alpha (yuva420p) for WebM, ProRes
   *  4444 with alpha for MOV. MP4 has no alpha and ignores it. Absent = opaque (parity). */
  alpha?: boolean;
}

/** Whether a spec encodes an alpha channel (MP4 never does). */
export function hasAlpha(spec: Pick<VideoArgsSpec, 'format' | 'alpha'>): boolean {
  return spec.alpha === true && spec.format !== 'mp4';
}

/** The numbered frame file the encoder reads: PNG keeps alpha, JPEG otherwise (parity). */
export function videoFrameFileName(spec: Pick<VideoArgsSpec, 'format' | 'alpha'>, i: number): string {
  return `frame${String(i).padStart(5, '0')}.${hasAlpha(spec) ? 'png' : 'jpg'}`;
}

export function evenDim(n: number): number {
  return Math.max(2, 2 * Math.floor(n / 2));
}

export function segmentPlan(frameCount: number, fps: number): Array<{ index: number; frames: number }> {
  const per = Math.max(1, fps * SEGMENT_SECONDS);
  const plan: Array<{ index: number; frames: number }> = [];
  for (let start = 0, index = 0; start < frameCount; start += per, index++) {
    plan.push({ index, frames: Math.min(per, frameCount - start) });
  }
  return plan.length ? plan : [{ index: 0, frames: 1 }];
}

export function segmentName(format: VideoFormat, index: number): string {
  return `seg_${String(index).padStart(3, '0')}.${format}`;
}

const VIDEO_CODEC: Record<'mp4' | 'webm', string[]> = {
  mp4: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p'],
  // -row-mt/-tile-columns/-threads pin vp9 off its multithreaded code paths — Task 1's slice-1
  // smoke probe (ffmpegClient.ts) proved this single-threaded @ffmpeg/core@0.12.10 build needs
  // it to avoid a "RuntimeError: memory access out of bounds" wasm trap across repeated vp9
  // execs; harmless defense-in-depth here too (one exec per run, spec §6 amendment).
  webm: ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p', '-row-mt', '0', '-tile-columns', '0', '-threads', '1'],
};

/** VP9 on a native ffmpeg: same quality settings, with libvpx's row multithreading on. */
const NATIVE_VP9 = ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p', '-row-mt', '1'];

/** Target bitrate in kbit/s for bitrate-driven encoders: about 0.12 bits per pixel per frame
 *  (≈ 7.5 Mbit/s at 1080p30), clamped to 1–50 Mbit/s. */
export function h264Kbps(width: number, height: number, fps: number): number {
  return Math.max(1000, Math.min(50000, Math.round((width * height * fps * 0.12) / 1000)));
}

/** ProRes through ffmpeg's own prores_ks: profile 4 = 4444 (alpha), 3 = 422 HQ. */
const PRORES_ALPHA = ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le'];
const PRORES_OPAQUE = ['-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le'];

/** VP9 with an alpha plane: libvpx needs alt-ref frames off to keep alpha. */
function vp9Alpha(args: readonly string[]): string[] {
  const out = args.map((a) => (a === 'yuv420p' ? 'yuva420p' : a));
  out.splice(out.indexOf('-pix_fmt'), 0, '-auto-alt-ref', '0');
  return out;
}

/** Codec flags for the spec's format and encoder. */
export function videoCodecArgs(spec: VideoArgsSpec): string[] {
  if (spec.format === 'mov') return spec.alpha ? PRORES_ALPHA : PRORES_OPAQUE;
  if (spec.format === 'webm') {
    const base = spec.native ? NATIVE_VP9 : VIDEO_CODEC.webm;
    return spec.alpha ? vp9Alpha(base) : base;
  }
  if (!spec.h264Encoder || spec.h264Encoder === 'libx264') return VIDEO_CODEC.mp4;
  const bitrate = `${h264Kbps(spec.width ?? 1280, spec.height ?? 720, spec.fps)}k`;
  switch (spec.h264Encoder) {
    case 'h264_videotoolbox':
      // allow_sw: fall back to Apple's software encoder on Macs (or VMs) without the hardware one.
      return ['-c:v', 'h264_videotoolbox', '-b:v', bitrate, '-allow_sw', '1', '-pix_fmt', 'yuv420p'];
    case 'h264_mf':
      return ['-c:v', 'h264_mf', '-b:v', bitrate, '-pix_fmt', 'nv12'];
    case 'libopenh264':
      return ['-c:v', 'libopenh264', '-b:v', bitrate, '-pix_fmt', 'yuv420p'];
  }
}

/** Encoder names from `ffmpeg -hide_banner -encoders` output (lines like " V....D libx264 ..."). */
export function parseFfmpegEncoders(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([VAS][.A-Z]{5})\s+(\S+)/.exec(line);
    if (m && m[2] !== '=') names.push(m[2]);
  }
  return names;
}

/** The best H.264 encoder an ffmpeg offers, or null when it has none we can drive. */
export function pickH264Encoder(encoders: readonly string[]): H264Encoder | null {
  return H264_ENCODER_PREFERENCE.find((e) => encoders.includes(e)) ?? null;
}

export function segmentEncodeArgs(spec: VideoArgsSpec, seg: { index: number; frames: number }): string[] {
  // Per-segment numbering restarts at 0 (frames are deleted after each segment), so there is
  // no global frame%05d ceiling and no -start_number bookkeeping (spec §6).
  return [
    '-framerate', String(spec.fps), '-i', hasAlpha(spec) ? 'frame%05d.png' : 'frame%05d.jpg', '-frames:v', String(seg.frames),
    ...videoCodecArgs(spec),
    segmentName(spec.format, seg.index),
  ];
}

export function concatListText(spec: VideoArgsSpec): string {
  return segmentPlan(spec.frameCount, spec.fps)
    .map((s) => `file '${segmentName(spec.format, s.index)}'\n`)
    .join('');
}

export function concatMuxArgs(spec: VideoArgsSpec): string[] {
  // PER-STREAM codec flags: a bare `-c copy` would claim the audio stream too (spec §6).
  const inputs = ['-f', 'concat', '-safe', '0', '-i', 'list.txt', ...(spec.hasAudio ? ['-i', 'mix.wav'] : [])];
  const audio = spec.hasAudio
    ? spec.format === 'mp4'
      ? ['-c:a', 'aac', '-b:a', '192k']
      : spec.format === 'mov'
        ? ['-c:a', 'pcm_s16le'] // ProRes travels with uncompressed sound in editing apps
        : ['-c:a', 'libopus', '-b:a', '128k']
    : [];
  const faststart = spec.format === 'mp4' ? ['-movflags', '+faststart'] : [];
  const shortest = spec.hasAudio ? ['-shortest'] : [];
  return [...inputs, '-c:v', 'copy', ...audio, ...faststart, ...shortest, `out.${spec.format}`];
}

/** WebM single-pass ruling (spec §6 amendment): vp9 on the vendored wasm core traps on a
 *  second exec per instance, so webm encodes in ONE invocation behind this frame cap. The
 *  segment/concat builders above stay webm-capable for the M10 native backend. */
export const WEBM_MAX_FRAMES = 1800;

/** WebM single-pass VIDEO-ONLY encode (spec §6 amendment). Splits the audio out of the vp9
 *  exec's argv so the audio-finish step (below) can be pure stream-copy — the SAME pattern
 *  `concatMuxArgs` already proves safe for MP4. This is a real, verified fix for one distinct
 *  bug (an ffmpeg CLI parse error when `-frames:v` preceded a second `-i`) but does NOT fully
 *  resolve a separate, still-unresolved defect: real (non-solid, rasterized) frame content
 *  reliably wasm-traps this vendored @ffmpeg/core@0.12.10 libvpx-vp9 build
 *  ("RuntimeError: memory access out of bounds"), confirmed via the real ffmpeg 'log' event
 *  stream (not guessed) — with NO audio at all, it reproduces at every tested width from 40px
 *  up (succeeds only at width=16, the dialog's own hard minimum); WITH audio present in the
 *  project it reproduces even AT width=16. See the WIDTH DEVIATION note in
 *  e2e/video-export.spec.ts for the full picture — flagged for the controller/next task, not
 *  resolved here. Produces `mid.webm` when the project has audio (finished by
 *  `singlePassMuxArgs` below), or `out.webm` directly when it doesn't (no second exec needed).
 */
export function singlePassArgs(spec: VideoArgsSpec): string[] {
  return [
    '-framerate', String(spec.fps), '-i', hasAlpha(spec) ? 'frame%05d.png' : 'frame%05d.jpg', '-frames:v', String(spec.frameCount),
    ...videoCodecArgs(spec),
    spec.hasAudio ? `mid.${spec.format}` : `out.${spec.format}`,
  ];
}

/** Second exec for a webm project WITH audio (see `singlePassArgs` doc): pure stream-copy of the
 *  vp9 video already encoded to `mid.webm`, muxed with `mix.wav` — no video re-encode, so this
 *  step never runs vp9 at all (the same `-c:v copy` pattern `concatMuxArgs` proves safe for
 *  MP4). */
export function singlePassMuxArgs(spec: VideoArgsSpec): string[] {
  return [
    '-i', `mid.${spec.format}`, '-i', 'mix.wav',
    '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '128k', '-shortest',
    `out.${spec.format}`,
  ];
}

export function videoMime(format: VideoFormat): string {
  return format === 'mp4' ? 'video/mp4' : format === 'mov' ? 'video/quicktime' : 'video/webm';
}
