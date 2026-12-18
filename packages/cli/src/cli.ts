/** The `savig` command line (roadmap 15 slice 5, spec 2026-12-12-agent-tooling): headless
 *  describe / validate / render / export for batch jobs and checks. Thin over `@savig/core` and
 *  `@savig/services`, the same code the editor and the MCP server use. `runCli` takes argv and
 *  output sinks and returns the exit code, so it is unit-testable without a process. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { addVideoReference, compileShort, decompileProject, describeProject, documentOutlineText, isolateScene, validateProject, type ShortDoc } from '@savig/core';
import { checkProjectJson, checkShortDoc, formatSchemaIssues, type SchemaIssue } from '@savig/core/schema';
import {
  renderAnimatedSvgNode,
  renderContactSheet,
  renderCssSvgNode,
  renderFramePng,
  renderGif,
  renderSpriteSheet,
  renderTextureAtlas,
  renderAnimatedImage,
  renderVideo,
  renderFrameSequence,
  migrateFile,
  installNodeTextMetrics,
  readAnimateSource,
  isAnimatePath,
  animateName,
  decodeVideo,
  type Region,
} from '@savig/core/node';

// Real font metrics (resvg) for Break Apart and rich text layout, as the MCP server does.
installNodeTextMetrics();
import { FORMAT_VERSION, SAVIG_VERSION, createProject, type Project } from '@savig/engine';
import {
  describeVersionReport,
  exportLottie,
  exportProject,
  loadSavig,
  migrateProjectWithReport,
  saveSavig,
  importLottieBytes,
  isDotLottieArchive,
  isLottieData,
  importLottie,
  importAnimate,
  isFlaArchive,
  isPsd,
  importPsd,
  sniffImage,
  type AssetBinaries,
  type VersionReport,
} from '@savig/services';
import { renderProjectDocument } from '@savig/services/export/renderDocument';

export interface CliIO {
  out(s: string): void;
  err(s: string): void;
}

/** A mistake in how the command was called: exit code 2. */
class UsageError extends Error {}
/** The input is not usable (unreadable, fails its schema): exit code 1. */
class InputError extends Error {}

export const USAGE = `savig <command> <file> [options]

Files: a .savig, a ShortDoc .json (the DSL), a project .json, or a Lottie animation
(bodymovin .json or .lottie), which every command reads as a converted project.

Commands:
  describe <file>              Summarize the project: scenes, objects, animated tracks.
                               --outline prints the document tree instead.
  validate <file> [--json]     Check the schema and the model. Exit 1 when there are errors.
  dsl <file> [-o doc.json]     Write the project as a ShortDoc (stdout without -o).
  render <file> -o out.png     One frame. --time s (default 0), --width px (default 960).
  sheet <file> -o out.png      Contact sheet. --count n (default 9) or --times 0,0.5,1;
                               --columns n, --cell-width px (default 200).
  gif <file> -o out.gif        Animated GIF. --fps n, --width px (default 480).
  apng <file> -o out.png       Lossless animated PNG, transparent unless --background.
  webp <file> -o out.webp      Lossless animated WebP, transparent unless --background.
                               Both: --fps n (max 60), --width px (default artboard), --once.
  video <file> -o out.mp4      Video with the system ffmpeg: .mp4 (H.264), .webm (VP9) or .mov
                               (ProRes); --transparent keeps alpha (webm / mov), --fps, --width.
  frames <file> -o dir|out.zip One image per frame (name_0001.png …) in a new folder or a
                               zip. --format png|svg, --fps n, --width px, --from n, --to n.
  atlas <file> -o out.zip      Texture atlas of library symbols (zip: png + TexturePacker JSON,
                               one animation per symbol, frames trimmed, repeats stored once).
                               --symbols a,b (ids or names; default all), --fps n, --scale n,
                               --padding px (default 2), --max-size px (default 4096), --pot,
                               --no-trim, --no-dedupe.
  export <file> -o out --format <format>
                               html (zip with index.html + runtime), svg (SMIL), css-svg,
                               static-svg, lottie (.json), sprite-sheet (zip: png + atlas),
                               savig (compile a ShortDoc to a .savig).
  migrate <file> [-o out]      Upgrade a .savig or project .json to file format ${FORMAT_VERSION}.
                               In place unless -o; an upgrade across a major keeps the
                               old file as name.vNN.savig. --check only reports, and
                               exits 1 when the file needs upgrading. --json for data.
  import <file> [-o out.savig] Convert a Lottie (.json / .lottie), an Adobe Animate document
                               (.fla from CS5 on, or an XFL folder) or a Photoshop .psd / .psb
                               to a .savig (default: beside it, same name). What can't carry
                               over is listed on stderr.
                               A video (.mp4, .mov, .webm, …; needs ffmpeg) becomes a document
                               at its picture size: a reference layer of its pictures (never
                               exported; --visible to draw them) and its sound (--mute leaves
                               it out). --fps n (default 24), --every n (a picture every n
                               frames), --from s, --length s, --width px (default 1280).
  version                      Print the Savig and file format versions (also --version).

Export html uses the document's publish settings (scale, autoplay, preloader, …).

Preview options (render, sheet, gif; --scene also for apng, webp, frames, video):
  --scene <id|index>           Only that scene, timed from its own start.
  --region x,y,w,h             Zoom in on part of the artboard (artboard units).
  --background <color>         Paint behind the frame (default white).
`;

const OPTIONS = {
  output: { type: 'string', short: 'o' },
  time: { type: 'string' },
  width: { type: 'string' },
  count: { type: 'string' },
  times: { type: 'string' },
  columns: { type: 'string' },
  'cell-width': { type: 'string' },
  fps: { type: 'string' },
  scene: { type: 'string' },
  region: { type: 'string' },
  background: { type: 'string' },
  format: { type: 'string' },
  from: { type: 'string' },
  to: { type: 'string' },
  once: { type: 'boolean' },
  transparent: { type: 'boolean' },
  every: { type: 'string' },
  length: { type: 'string' },
  mute: { type: 'boolean' },
  symbols: { type: 'string' },
  scale: { type: 'string' },
  padding: { type: 'string' },
  'max-size': { type: 'string' },
  pot: { type: 'boolean' },
  'no-trim': { type: 'boolean' },
  'no-dedupe': { type: 'boolean' },
  visible: { type: 'boolean' },
  json: { type: 'boolean' },
  check: { type: 'boolean' },
  outline: { type: 'boolean' },
  version: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

type Opts = { [K in keyof typeof OPTIONS]?: (typeof OPTIONS)[K]['type'] extends 'boolean' ? boolean : string };

interface Loaded {
  project: Project;
  binaries: AssetBinaries;
  /** How the input was read: a ShortDoc is compiled, a project file is migrated. */
  kind: 'savig' | 'shortdoc' | 'project-json' | 'lottie' | 'animate' | 'photoshop';
  /** Schema problems in the input (ShortDoc or project JSON). */
  schema: SchemaIssue[];
  /** For a .savig or project .json: its file format and what loading did to it. */
  versionReport?: VersionReport;
  /** For a Lottie, Animate or Photoshop document: what the import could not carry over. */
  warnings?: string[];
}

function loadLottie(path: string, source: Uint8Array | unknown): Loaded {
  try {
    const name = path.replace(/^.*[\\/]/, '').replace(/\.(json|lottie)$/i, '');
    const opts = name ? { name } : {};
    const { project, warnings } = source instanceof Uint8Array ? importLottieBytes(source, opts) : importLottie(source, opts);
    return { project, binaries: {}, kind: 'lottie', schema: [], warnings };
  } catch (e) {
    throw new InputError(`${path}: ${(e as Error).message}`);
  }
}

function loadAnimate(path: string): Loaded {
  try {
    const name = animateName(path);
    const { project, warnings } = importAnimate(readAnimateSource(path), name ? { name } : {});
    return { project, binaries: {}, kind: 'animate', schema: [], warnings };
  } catch (e) {
    throw new InputError(`${path}: ${(e as Error).message}`);
  }
}

function isProjectJson(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  const meta = o.meta as Record<string, unknown> | undefined;
  return !!meta && typeof meta.version === 'number' && Array.isArray(o.assets);
}

const VIDEO_FILE = /\.(mp4|m4v|mov|webm|mkv|avi|ogv)$/i;

/** `savig import clip.mp4` (roadmap 19): a new document at the video's picture size holding the
 *  clip as a frame layer of pictures (a reference layer unless --visible) plus its sound. */
function importVideoFile(file: string, opts: Opts, io: CliIO): number {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(file));
  } catch (e) {
    throw new InputError(`cannot read ${file}: ${(e as Error).message}`);
  }
  const fps = Math.min(120, Math.max(1, num(opts, 'fps', 24)!));
  const every = Math.max(1, Math.round(num(opts, 'every', 1)!));
  const from = num(opts, 'from');
  const length = num(opts, 'length');
  let decoded;
  try {
    decoded = decodeVideo(file, bytes, {
      fps: fps / every,
      maxWidth: num(opts, 'width', 1280)!,
      ...(from !== undefined ? { start: from } : {}),
      ...(length !== undefined ? { duration: length } : {}),
      audio: !opts.mute,
    });
  } catch (e) {
    throw new InputError(`${file}: ${(e as Error).message.replace(/^savig\/core: /, '')}`);
  }
  const size = sniffImage(decoded.frames[0]);
  if (!size) throw new InputError(`${file}: the decoded pictures could not be read`);
  const name = file.replace(/^.*[\\/]/, '').replace(VIDEO_FILE, '') || 'Video';
  const seconds = (decoded.frames.length * every) / fps;
  const base = createProject({ name, width: size.width, height: size.height, fps, duration: seconds, durationMode: 'manual' });
  const r = addVideoReference(base, {
    frames: decoded.frames, hold: every, start: 0, x: 0, y: 0, name, guide: !opts.visible,
    ...(decoded.audio ? { audio: decoded.audio } : {}),
  });
  const out = opts.output ? resolve(opts.output) : resolve(file).replace(VIDEO_FILE, '.savig');
  write(out.toLowerCase().endsWith('.savig') ? out : `${out}.savig`, saveSavig({ project: r.project, binaries: r.binaries ?? {} }), io);
  if (!opts.mute && !decoded.audio) io.err('warning: the clip has no sound.\n');
  return 0;
}

/** Read a .savig, a ShortDoc .json or a project .json. With `strict`, schema problems stop here. */
function load(path: string, strict: boolean): Loaded {
  // An Animate document: a .fla, an XFL folder or its .xfl / DOMDocument.xml.
  if (isAnimatePath(path) && !/\.fla$/i.test(path)) return loadAnimate(path);
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(path));
  } catch (e) {
    throw new InputError(`cannot read ${path}: ${(e as Error).message}`);
  }
  if (isPsd(bytes)) {
    try {
      const name = path.replace(/^.*[\\/]/, '').replace(/\.(psd|psb)$/i, '');
      const { project, warnings } = importPsd(bytes, name ? { name } : {});
      return { project, binaries: {}, kind: 'photoshop', schema: [], warnings };
    } catch (e) {
      throw new InputError(`${path}: ${(e as Error).message}`);
    }
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    if (isDotLottieArchive(bytes)) return loadLottie(path, bytes);
    if (isFlaArchive(bytes)) return loadAnimate(path);
    try {
      const file = loadSavig(bytes);
      return {
        project: file.project, binaries: file.binaries, kind: 'savig', schema: checkProjectJson(JSON.parse(JSON.stringify(file.project))),
        ...(file.versionReport ? { versionReport: file.versionReport } : {}),
      };
    } catch (e) {
      throw new InputError(`${path} is not a readable .savig: ${(e as Error).message}`);
    }
  }
  // A Flash CS4-or-older .fla: the importer says what to do with it.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return loadAnimate(path);
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    throw new InputError(`${path} is neither a .savig nor JSON: ${(e as Error).message}`);
  }
  if (isLottieData(data)) return loadLottie(path, data);
  if (isProjectJson(data)) {
    let migrated: { project: Project; report: VersionReport };
    try {
      migrated = migrateProjectWithReport(data);
    } catch (e) {
      throw new InputError(`${path}: ${(e as Error).message}`);
    }
    const { project, report } = migrated;
    return { project, binaries: {}, kind: 'project-json', schema: checkProjectJson(JSON.parse(JSON.stringify(project))), versionReport: report };
  }
  const schema = checkShortDoc(data);
  if (schema.length) {
    if (strict) throw new InputError(`${path} doesn't match the ShortDoc schema:\n${formatSchemaIssues(schema)}`);
    // validate still reports the model checks when the doc compiles despite schema problems.
    try {
      return { project: compileShort(data as ShortDoc), binaries: {}, kind: 'shortdoc', schema };
    } catch {
      throw new InputError(`${path} doesn't match the ShortDoc schema:\n${formatSchemaIssues(schema)}`);
    }
  }
  return { project: compileShortSafe(data), binaries: {}, kind: 'shortdoc', schema };
}

function compileShortSafe(data: unknown): Project {
  try {
    return compileShort(data as ShortDoc);
  } catch (e) {
    throw new InputError((e as Error).message);
  }
}

function num(opts: Opts, key: keyof Opts, fallback?: number): number | undefined {
  const raw = opts[key];
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (typeof raw !== 'string' || raw.trim() === '' || !Number.isFinite(n)) throw new UsageError(`--${key} must be a number (got "${String(raw)}")`);
  return n;
}

function region(opts: Opts): Region | undefined {
  if (opts.region === undefined) return undefined;
  const parts = opts.region.split(',').map((p) => Number(p.trim()));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) throw new UsageError('--region must be x,y,width,height (four numbers)');
  const [x, y, width, height] = parts;
  return { x, y, width, height };
}

function preview(project: Project, opts: Opts): Project {
  if (opts.scene === undefined) return project;
  const scene = /^\d+$/.test(opts.scene) ? Number(opts.scene) : opts.scene;
  try {
    return isolateScene(project, scene);
  } catch (e) {
    throw new UsageError((e as Error).message.replace(/^savig\/core: /, ''));
  }
}

function needOutput(opts: Opts, what: string): string {
  if (!opts.output) throw new UsageError(`${what} needs -o <file>`);
  return resolve(opts.output);
}

function write(path: string, data: Uint8Array | string, io: CliIO): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  io.out(`Wrote ${path} (${typeof data === 'string' ? Buffer.byteLength(data) : data.length} bytes)\n`);
}

const FORMATS = ['html', 'svg', 'css-svg', 'static-svg', 'lottie', 'sprite-sheet', 'savig'] as const;

function runCommand(command: string, file: string, opts: Opts, io: CliIO): number {
  switch (command) {
    case 'describe': {
      const { project, versionReport } = load(file, true);
      const note = versionReport ? describeVersionReport(versionReport) : null;
      if (note) io.out(`${note}\n\n`);
      io.out(`${opts.outline ? documentOutlineText(project) : describeProject(project)}\n`);
      return 0;
    }
    case 'migrate': {
      let result;
      try {
        result = migrateFile(file, { ...(opts.output ? { output: opts.output } : {}), ...(opts.check ? { check: true } : {}) });
      } catch (e) {
        throw new InputError((e as Error).message);
      }
      if (opts.json) {
        const { report, path, kind, needsUpgrade, wrote, backup } = result;
        io.out(`${JSON.stringify({ path, kind, ...report, needsUpgrade, ...(wrote ? { wrote } : {}), ...(backup ? { backup } : {}) }, null, 2)}\n`);
      } else io.out(`${result.message}\n`);
      return opts.check && result.needsUpgrade ? 1 : 0;
    }
    case 'import': {
      if (VIDEO_FILE.test(file)) return importVideoFile(file, opts, io);
      const loaded = load(file, true);
      if (loaded.kind !== 'lottie' && loaded.kind !== 'animate' && loaded.kind !== 'photoshop') {
        throw new InputError(`${file} is not a Lottie animation (.json or .lottie), an Animate document (.fla or XFL folder) or a Photoshop document (.psd or .psb)`);
      }
      const stem = loaded.kind === 'animate' ? join(dirname(resolve(file.replace(/[\\/]DOMDocument\.xml$/, ''))), animateName(file)) : resolve(file).replace(/\.(json|lottie|psd|psb)$/i, '');
      const out = opts.output ? resolve(opts.output) : `${stem}.savig`;
      write(out.toLowerCase().endsWith('.savig') ? out : `${out}.savig`, saveSavig({ project: loaded.project, binaries: {} }), io);
      for (const w of loaded.warnings ?? []) io.err(`warning: ${w}\n`);
      return 0;
    }
    case 'validate': {
      const { project, schema, kind } = load(file, false);
      const model = validateProject(project);
      const issues = [
        ...schema.map((i) => ({ severity: 'error' as const, code: 'schema', message: `${i.path}: ${i.message}` })),
        ...model.map((i) => ({ severity: i.severity, code: i.code, message: i.message })),
      ];
      const errors = issues.filter((i) => i.severity === 'error').length;
      if (opts.json) io.out(`${JSON.stringify({ file, kind, errors, warnings: issues.length - errors, issues }, null, 2)}\n`);
      else {
        for (const i of issues) io.out(`[${i.severity}] ${i.code}: ${i.message}\n`);
        io.out(`${errors} error${errors === 1 ? '' : 's'}, ${issues.length - errors} warning${issues.length - errors === 1 ? '' : 's'} in ${file}\n`);
      }
      return errors ? 1 : 0;
    }
    case 'dsl': {
      const doc = `${JSON.stringify(decompileProject(load(file, true).project), null, 2)}\n`;
      if (opts.output) write(resolve(opts.output), doc, io);
      else io.out(doc);
      return 0;
    }
    case 'render': {
      const out = needOutput(opts, 'render');
      const project = preview(load(file, true).project, opts);
      const png = renderFramePng(project, num(opts, 'time', 0)!, { width: num(opts, 'width', 960), region: region(opts), background: opts.background });
      write(out, png, io);
      return 0;
    }
    case 'atlas': {
      const out = needOutput(opts, 'atlas');
      const { project } = load(file, true);
      try {
        const atlas = renderTextureAtlas(project, {
          symbols: opts.symbols?.split(',').map((x) => x.trim()).filter(Boolean),
          fps: num(opts, 'fps'),
          scale: num(opts, 'scale'),
          padding: num(opts, 'padding'),
          maxSize: num(opts, 'max-size'),
          powerOfTwo: !!opts.pot,
          trim: !opts['no-trim'],
          dedupe: !opts['no-dedupe'],
        });
        write(out, atlas.zip(), io);
        const n = atlas.plan.clips.length;
        io.out(`${n} symbol${n === 1 ? '' : 's'}, ${atlas.frameCount} frame${atlas.frameCount === 1 ? '' : 's'} (${atlas.uniqueCount} distinct) in a ${atlas.width}×${atlas.height}px atlas\n`);
        for (const w of atlas.warnings) io.err(`warning: ${w}\n`);
      } catch (e) {
        throw new UsageError((e as Error).message.replace(/^savig\/core: /, ''));
      }
      return 0;
    }
    case 'sheet': {
      const out = needOutput(opts, 'sheet');
      const project = preview(load(file, true).project, opts);
      const times = opts.times?.split(',').map((t) => {
        const n = Number(t.trim());
        if (!Number.isFinite(n)) throw new UsageError('--times must be comma-separated seconds, e.g. 0,0.5,1');
        return n;
      });
      try {
        const sheet = renderContactSheet(project, {
          count: num(opts, 'count'),
          times,
          columns: num(opts, 'columns'),
          cellWidth: num(opts, 'cell-width'),
          region: region(opts),
          background: opts.background,
        });
        write(out, sheet.png, io);
        io.out(`${sheet.times.length} frames at ${sheet.times.map((t) => `${t}s`).join(', ')}\n`);
      } catch (e) {
        throw new UsageError((e as Error).message.replace(/^savig\/core: /, ''));
      }
      return 0;
    }
    case 'gif': {
      const out = needOutput(opts, 'gif');
      const project = preview(load(file, true).project, opts);
      write(out, renderGif(project, { fps: num(opts, 'fps'), width: num(opts, 'width', 480), region: region(opts), background: opts.background }), io);
      return 0;
    }
    case 'apng':
    case 'webp': {
      const out = needOutput(opts, command);
      const project = preview(load(file, true).project, opts);
      try {
        const r = renderAnimatedImage(project, command, { fps: num(opts, 'fps'), width: num(opts, 'width'), loop: !opts.once, background: opts.background });
        write(out, r.bytes, io);
        io.out(`${r.frameCount} frames at ${r.fps} fps, ${r.width}×${r.height}px\n`);
      } catch (e) {
        throw new UsageError((e as Error).message.replace(/^savig\/core: /, ''));
      }
      return 0;
    }
    case 'video': {
      const out = needOutput(opts, 'video');
      const format = (opts.format ?? out.split('.').pop()?.toLowerCase()) as 'mp4' | 'webm' | 'mov';
      if (!['mp4', 'webm', 'mov'].includes(format)) throw new UsageError('video --format must be mp4, webm or mov (or name the file .mp4 / .webm / .mov)');
      const project = preview(load(file, true).project, opts);
      try {
        const r = renderVideo(project, { format, fps: num(opts, 'fps'), width: num(opts, 'width'), transparent: !!opts.transparent, background: opts.background });
        write(out, r.bytes, io);
        io.out(`${r.frameCount} frames at ${r.fps} fps, ${r.width}×${r.height}px, ${r.codec}${opts.transparent ? ' with alpha' : ''}\n`);
      } catch (e) {
        throw new UsageError((e as Error).message.replace(/^savig\/core: /, ''));
      }
      return 0;
    }
    case 'frames': {
      const out = needOutput(opts, 'frames');
      const format = opts.format ?? 'png';
      if (format !== 'png' && format !== 'svg') throw new UsageError('frames --format must be png or svg (JPEG frames: use the editor)');
      const project = preview(load(file, true).project, opts);
      let r;
      try {
        r = renderFrameSequence(project, { format, fps: num(opts, 'fps'), width: num(opts, 'width'), from: num(opts, 'from'), to: num(opts, 'to'), background: opts.background });
      } catch (e) {
        throw new UsageError((e as Error).message.replace(/^savig\/core: /, ''));
      }
      if (/\.zip$/i.test(out)) write(out, r.zip(), io);
      else {
        mkdirSync(out, { recursive: true });
        for (const f of r.files) {
          try {
            writeFileSync(join(out, f.name), f.bytes, { flag: 'wx' });
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new UsageError(`${join(out, f.name)} already exists; pick a new folder`);
            throw e;
          }
        }
        io.out(`Wrote ${r.files.length} frames to ${out}\n`);
      }
      return 0;
    }
    case 'export': {
      const format = opts.format as (typeof FORMATS)[number] | undefined;
      if (!format || !FORMATS.includes(format)) throw new UsageError(`export needs --format ${FORMATS.join('|')}`);
      const out = needOutput(opts, 'export');
      const { project, binaries } = load(file, true);
      switch (format) {
        case 'html':
          write(out, exportProject(project, binaries), io);
          break;
        case 'svg':
          write(out, renderAnimatedSvgNode(project), io);
          break;
        case 'css-svg':
          write(out, renderCssSvgNode(project), io);
          break;
        case 'static-svg':
          write(out, renderProjectDocument(project), io);
          break;
        case 'lottie': {
          const { animation, warnings } = exportLottie(project);
          write(out, JSON.stringify(animation), io);
          for (const w of warnings) io.err(`warning: ${w}\n`);
          break;
        }
        case 'sprite-sheet':
          try {
            write(out, renderSpriteSheet(project, { fps: num(opts, 'fps') ?? project.meta.fps, frameWidth: num(opts, 'width', 128)!, columns: num(opts, 'columns') }).zip(), io);
          } catch (e) {
            throw new UsageError((e as Error).message);
          }
          break;
        case 'savig':
          write(out.toLowerCase().endsWith('.savig') ? out : `${out}.savig`, saveSavig({ project, binaries }), io);
          break;
      }
      return 0;
    }
    default:
      throw new UsageError(`unknown command "${command}"`);
  }
}

export function runCli(argv: string[], io: CliIO): number {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    io.err(`savig: ${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const opts = parsed.values as Opts;
  const [command, file, ...extra] = parsed.positionals;
  if (opts.version || command === 'version') {
    io.out(`Savig ${SAVIG_VERSION} (file format ${FORMAT_VERSION})\n`);
    return 0;
  }
  if (opts.help || !command || command === 'help') {
    io.out(USAGE);
    return 0;
  }
  try {
    if (!file) throw new UsageError(`${command} needs a file`);
    if (extra.length) throw new UsageError(`unexpected argument "${extra[0]}"`);
    // An XFL folder (an unpacked Animate document) is the one input without an extension.
    if (extname(file) === '' && !isAnimatePath(file)) throw new UsageError(`"${file}" has no extension; give a .savig or .json file`);
    return runCommand(command, resolve(file), opts, io);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`savig: ${e.message}\n\nRun "savig help" for usage.\n`);
      return 2;
    }
    io.err(`savig: ${(e as Error).message}\n`);
    return 1;
  }
}
