// Upgrade a .savig or project .json on disk to this build's file format (spec
// 2026-12-12-semver-versioning, slice 3). Shared by `savig migrate` and the MCP `migrate_file`
// tool so both follow the editor's rules: a newer major is refused, a newer minor is left alone
// unless written elsewhere, and an in-place upgrade across a major keeps one copy of the old file.
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import {
  loadSavig,
  migrateProjectWithReport,
  saveSavig,
  stableJson,
  stampFormat,
  type AssetBinaries,
  type VersionReport,
} from '@savig/services';
import type { Project } from '@savig/engine';

export interface MigrateFileOptions {
  /** Write the upgraded file here instead of over the input. */
  output?: string;
  /** Only report; write nothing. */
  check?: boolean;
}

export interface MigrateFileResult {
  path: string;
  kind: 'savig' | 'project-json';
  report: VersionReport;
  /** True when the file is older than this build's format. */
  needsUpgrade: boolean;
  /** Where the upgraded file went, when one was written. */
  wrote?: string;
  /** The copy of the old file kept by an in-place upgrade across a major. */
  backup?: string;
  /** What happened, for people. */
  message: string;
}

function readInput(path: string): { kind: 'savig' | 'project-json'; project: Project; binaries: AssetBinaries; report: VersionReport } {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(path));
  } catch (e) {
    throw new Error(`cannot read ${path}: ${(e as Error).message}`);
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const file = loadSavig(bytes);
    return { kind: 'savig', project: file.project, binaries: file.binaries, report: file.versionReport! };
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(`${path} is neither a .savig nor JSON.`);
  }
  const meta = (data as { meta?: { version?: unknown } } | null)?.meta;
  if (!meta || typeof meta.version !== 'number') {
    throw new Error(`${path} is not a Savig project. A ShortDoc has no file format: compile it with "savig export --format savig".`);
  }
  const { project, report } = migrateProjectWithReport(data);
  return { kind: 'project-json', project, binaries: {}, report };
}

function describeState(r: VersionReport): string {
  const by = r.savedWith ? ` (saved by Savig ${r.savedWith})` : '';
  if (r.status === 'upgraded') return `format ${r.fileFormat}${by}: older than ${r.format}`;
  if (r.status === 'newer-minor') return `format ${r.fileFormat}${by}: newer than this Savig's ${r.format}`;
  return `format ${r.fileFormat}${by}: up to date`;
}

export function migrateFile(input: string, opts: MigrateFileOptions = {}): MigrateFileResult {
  const path = resolve(input);
  const { kind, project, binaries, report } = readInput(path);
  const needsUpgrade = report.status === 'upgraded';
  const base = { path, kind, report, needsUpgrade };
  const state = describeState(report);

  if (opts.check) {
    return { ...base, message: `${path}: ${state}.${needsUpgrade ? ` Run "savig migrate" to upgrade it (${report.steps.join(' -> ')}).` : ''}` };
  }
  const target = opts.output ? resolve(opts.output) : path;
  if (target === path && !needsUpgrade) {
    const why = report.status === 'newer-minor'
      ? ' Not rewritten: saving it with this Savig could drop features it does not know. Use -o to write a copy anyway.'
      : ' Nothing to do.';
    return { ...base, message: `${path}: ${state}.${why}` };
  }

  let backup: string | undefined;
  const crossesMajor = needsUpgrade && report.fileFormat.split('.')[0] !== report.format.split('.')[0];
  if (target === path && crossesMajor) {
    // Film.savig -> Film.v12.savig, the editor's name; a project .json keeps its own extension.
    const ext = extname(path);
    const copy = join(dirname(path), `${basename(path, ext)}.v${report.fileFormat.split('.')[0]}${ext}`);
    try {
      copyFileSync(path, copy, constants.COPYFILE_EXCL);
      backup = copy;
    } catch {
      // A backup from an earlier run is already there: keep it.
    }
  }
  const stamped = stampFormat(project);
  const bytes = kind === 'savig' ? saveSavig({ project, binaries }) : `${stableJson(stamped)}\n`;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
  const what = needsUpgrade ? `Upgraded ${path} from format ${report.fileFormat} to ${report.format}` : `Wrote ${path} (${state}) as format ${report.format}`;
  const lines = [`${what} -> ${target}.`];
  if (backup) lines.push(`Kept the old file as ${backup}.`);
  if (report.status === 'newer-minor') lines.push('Warning: the file came from a newer Savig; fields this version does not know may be gone from the copy.');
  return { ...base, wrote: target, ...(backup ? { backup } : {}), message: lines.join('\n') };
}
