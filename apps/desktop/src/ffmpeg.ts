// Native video encoding (Roadmap 14 slice 8). The page rasterizes frames exactly as on the web
// and drives the same argv (packages/services/src/export/videoArgs.ts); main runs a real ffmpeg
// in a private temp folder per export. The page never names a path: file names are bare names
// inside that folder, and every argv is checked against what videoArgs can produce.
import { spawn, execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseFfmpegEncoders, pickH264Encoder } from '../../../packages/services/src/export/videoArgs';
import type { DesktopFfmpegInfo } from '../../../packages/services/src/platform/desktopBridge';

/** Bare file names only: no folders, no protocols ("concat:", "pipe:"), no leading dot. */
const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.%-]{0,63}$/;
export const isSafeName = (name: unknown): name is string => typeof name === 'string' && SAFE_NAME.test(name) && !name.includes('..');

/** Flags videoArgs emits, with the values each may take (a RegExp or a list). */
const VALUE = /^[A-Za-z0-9_.+%-]{1,64}$/;
const FLAGS: Record<string, RegExp | readonly string[]> = {
  '-framerate': /^\d{1,3}$/,
  '-frames:v': /^\d{1,7}$/,
  '-i': SAFE_NAME,
  '-c:v': ['libx264', 'h264_videotoolbox', 'h264_mf', 'libopenh264', 'libvpx-vp9', 'prores_ks', 'copy'],
  '-c:a': ['aac', 'libopus', 'opus', 'copy', 'pcm_s16le'],
  '-preset': VALUE,
  '-crf': /^\d{1,2}$/,
  '-pix_fmt': ['yuv420p', 'nv12', 'yuva420p', 'yuva444p10le', 'yuv422p10le'],
  // Transparent video (roadmap 20): ProRes profile 4 = 4444, 3 = 422 HQ; VP9 alpha needs alt-ref off.
  '-profile:v': ['3', '4'],
  '-auto-alt-ref': ['0'],
  '-b:v': /^\d{1,6}k?$/,
  '-b:a': /^\d{1,6}k?$/,
  '-deadline': ['good', 'realtime', 'best'],
  '-cpu-used': /^-?\d$/,
  '-row-mt': /^[01]$/,
  '-tile-columns': /^\d$/,
  '-threads': /^\d{1,2}$/,
  '-allow_sw': /^[01]$/,
  '-f': ['concat', 'image2'],
  '-safe': /^[01]$/,
  '-movflags': ['+faststart'],
  '-shortest': [],
  // Video reference import (services import/videoFrames.ts): seek, sample, scale, soundtrack.
  '-ss': /^\d{1,5}(\.\d{1,3})?$/,
  '-t': /^\d{1,5}(\.\d{1,3})?$/,
  '-vf': /^fps=\d{1,2}(\.\d{1,3})?,scale=w='min\(\d{2,4},iw\)':h=-2$/,
  '-q:v': /^\d{1,2}$/,
  '-vn': [],
  '-ac': /^[12]$/,
  '-ar': /^\d{4,6}$/,
};
const OUTPUT_EXT = /\.(mp4|webm|mov|jpg|png|wav)$/;

/** Throws unless every token is a known flag with an allowed value or a safe output name. */
export function validateFfmpegArgs(args: unknown): string[] {
  if (!Array.isArray(args) || args.length > 64 || !args.every((a) => typeof a === 'string')) throw new Error('ffmpeg: bad argv');
  const out = args as string[];
  for (let i = 0; i < out.length; i++) {
    const token = out[i]!;
    const rule = FLAGS[token];
    if (rule) {
      if (Array.isArray(rule) && rule.length === 0) continue; // a bare switch
      const value = out[++i];
      const ok = value !== undefined && (rule instanceof RegExp ? rule.test(value) : (rule as readonly string[]).includes(value));
      if (!ok) throw new Error(`ffmpeg: ${token} ${value ?? ''} is not allowed`);
      continue;
    }
    if (isSafeName(token) && OUTPUT_EXT.test(token)) continue; // an output file
    throw new Error(`ffmpeg: ${token} is not allowed`);
  }
  return out;
}

/** A concat list may only name segment files in the same folder. */
export function validateConcatList(text: string): boolean {
  return text.split('\n').every((line) => line === '' || /^file '[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}'$/.test(line) && !line.includes('..'));
}

/** The ffmpeg to run: SAVIG_FFMPEG_PATH, the copy bundled with the app, then one on PATH. */
export function resolveFfmpegPath(resourcesPath: string, env: NodeJS.ProcessEnv = process.env, platform = process.platform): string | null {
  if (env.SAVIG_FFMPEG_PATH) return existsSync(env.SAVIG_FFMPEG_PATH) ? env.SAVIG_FFMPEG_PATH : null;
  const exe = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const bundled = path.join(resourcesPath, 'ffmpeg', exe);
  if (existsSync(bundled)) return bundled;
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (dir && existsSync(path.join(dir, exe))) return path.join(dir, exe);
  }
  return null;
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

/** What this ffmpeg can encode. Never throws: an unusable ffmpeg reports unavailable. */
export async function probeFfmpeg(ffmpegPath: string | null): Promise<DesktopFfmpegInfo> {
  const none: DesktopFfmpegInfo = { available: false, h264: null, vp9: false, aac: false, opus: false, prores: false };
  if (!ffmpegPath) return none;
  try {
    const [encodersText, versionText] = await Promise.all([run(ffmpegPath, ['-hide_banner', '-encoders']), run(ffmpegPath, ['-hide_banner', '-version'])]);
    const encoders = parseFfmpegEncoders(encodersText);
    const version = /ffmpeg version (\S+)/.exec(versionText)?.[1];
    return {
      available: true,
      h264: pickH264Encoder(encoders),
      vp9: encoders.includes('libvpx-vp9'),
      aac: encoders.includes('aac'),
      opus: encoders.includes('libopus'),
      prores: encoders.includes('prores_ks'),
      ...(version ? { version } : {}),
    };
  } catch {
    return none;
  }
}

/** Frame number from ffmpeg's `-progress` key=value stream, or null. */
export function parseProgressFrame(chunk: string): number | null {
  let last: number | null = null;
  for (const m of chunk.matchAll(/^frame=(\d+)$/gm)) last = Number(m[1]);
  return last;
}

interface Job {
  dir: string;
  owner: number;
  child: ChildProcess | null;
}

const MAX_JOBS_PER_OWNER = 4;
const MAX_FILE_BYTES = 2 * 1024 ** 3;

/** Export jobs: one temp folder each, owned by one window (webContents id). */
export class FfmpegJobs {
  private readonly jobs = new Map<string, Job>();
  private next = 1;

  constructor(private readonly ffmpegPath: () => string | null) {}

  async open(owner: number): Promise<string> {
    if (!this.ffmpegPath()) throw new Error('ffmpeg is not available');
    if ([...this.jobs.values()].filter((j) => j.owner === owner).length >= MAX_JOBS_PER_OWNER) throw new Error('ffmpeg: too many exports at once');
    const dir = await mkdtemp(path.join(os.tmpdir(), 'savig-video-'));
    const id = `job${this.next++}`;
    this.jobs.set(id, { dir, owner, child: null });
    return id;
  }

  private job(owner: number, id: unknown): Job {
    const job = typeof id === 'string' ? this.jobs.get(id) : undefined;
    if (!job || job.owner !== owner) throw new Error('ffmpeg: unknown export');
    return job;
  }

  private file(job: Job, name: unknown): string {
    if (!isSafeName(name)) throw new Error('ffmpeg: bad file name');
    return path.join(job.dir, name);
  }

  async write(owner: number, id: unknown, name: unknown, bytes: Uint8Array): Promise<void> {
    const job = this.job(owner, id);
    const file = this.file(job, name);
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('ffmpeg: file too large');
    if ((name as string).endsWith('.txt') && !validateConcatList(new TextDecoder().decode(bytes))) throw new Error('ffmpeg: bad concat list');
    await writeFile(file, bytes);
  }

  async read(owner: number, id: unknown, name: unknown): Promise<Uint8Array> {
    const job = this.job(owner, id);
    return new Uint8Array(await readFile(this.file(job, name)));
  }

  async remove(owner: number, id: unknown, name: unknown): Promise<void> {
    const job = this.job(owner, id);
    await unlink(this.file(job, name)).catch(() => undefined);
  }

  /** Runs ffmpeg in the job's folder. `onFrame` gets the frame count as it encodes. */
  exec(owner: number, id: unknown, args: unknown, onFrame: (frame: number) => void): Promise<void> {
    const job = this.job(owner, id);
    const argv = validateFfmpegArgs(args);
    const bin = this.ffmpegPath();
    if (!bin) return Promise.reject(new Error('ffmpeg is not available'));
    if (job.child) return Promise.reject(new Error('ffmpeg: already running'));
    return new Promise((resolve, reject) => {
      const child = spawn(bin, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats', ...argv], {
        cwd: job.dir,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      job.child = child;
      let stderr = '';
      child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
        const frame = parseProgressFrame(chunk);
        if (frame !== null) onFrame(frame);
      });
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-4000);
      });
      child.on('error', (err) => {
        job.child = null;
        reject(err);
      });
      child.on('close', (code, signal) => {
        job.child = null;
        if (code === 0) resolve();
        else reject(new Error(signal ? 'ffmpeg was stopped' : `ffmpeg failed (exit ${code}): ${stderr.trim().split('\n').slice(-3).join(' ') || 'no output'}`));
      });
    });
  }

  /** Stops any running encode and deletes the job's folder. */
  async close(owner: number, id: unknown): Promise<void> {
    let job: Job;
    try {
      job = this.job(owner, id);
    } catch {
      return;
    }
    this.jobs.delete(id as string);
    job.child?.kill();
    await rm(job.dir, { recursive: true, force: true }).catch(() => undefined);
  }

  /** Closes every job a window owns (the window closed or reloaded). */
  async closeOwner(owner: number): Promise<void> {
    await Promise.all([...this.jobs.entries()].filter(([, j]) => j.owner === owner).map(([id]) => this.close(owner, id)));
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.jobs.entries()].map(([id, j]) => this.close(j.owner, id)));
  }
}
