import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Project } from '@savig/engine';
import { SavigLoadError } from '../errors';
import { stableJson } from '../json';
import type { AssetBinaries } from '../export/buildBundle';
import { migrateProjectWithReport, stampFormat, type VersionReport } from './migrate';

export interface SavigFile {
  project: Project;
  binaries: AssetBinaries;
  /** Set by loads: the file's format and what migrateProjectWithReport did to it. */
  versionReport?: VersionReport;
}

const PROJECT_ENTRY = 'project.json';
const ASSET_PREFIX = 'assets/';

export function saveSavig(file: SavigFile): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    [PROJECT_ENTRY]: strToU8(stableJson(stampFormat(file.project))),
  };
  for (const id of Object.keys(file.binaries).sort()) {
    entries[`${ASSET_PREFIX}${id}`] = file.binaries[id];
  }
  return zipSync(entries);
}

export function loadSavig(bytes: Uint8Array): SavigFile {
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes);
  } catch {
    throw new SavigLoadError('File is not a valid .savig archive.');
  }

  const projectEntry = unzipped[PROJECT_ENTRY];
  if (!projectEntry) throw new SavigLoadError('Archive is missing project.json.');

  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(projectEntry));
  } catch {
    throw new SavigLoadError('project.json is corrupt.');
  }
  // migrateProject throws SavigLoadError / UnsupportedVersionError, which
  // propagate unwrapped so callers can distinguish them.
  const { project, report } = migrateProjectWithReport(raw);

  const binaries: AssetBinaries = {};
  for (const path of Object.keys(unzipped)) {
    if (path.startsWith(ASSET_PREFIX)) binaries[path.slice(ASSET_PREFIX.length)] = unzipped[path];
  }

  return { project, binaries, versionReport: report };
}

const SESSION_ENTRY = 'session.json';
const SESSION_PREFIX = 'session/';

/** Several open documents (roadmap 18 document tabs) in one autosave: the active one is an ordinary
 *  .savig at the root, so any loader reads it, and the others ride along as nested .savig files
 *  plus `session.json` with their order. One document saves exactly as saveSavig. */
export function saveSavigSession(docs: SavigFile[], active: number): Uint8Array {
  if (docs.length <= 1) return saveSavig(docs[0]);
  const at = Math.max(0, Math.min(docs.length - 1, active));
  const entries: Record<string, Uint8Array> = unzipSync(saveSavig(docs[at]));
  entries[SESSION_ENTRY] = strToU8(JSON.stringify({ version: 1, count: docs.length, active: at }));
  docs.forEach((d, i) => {
    if (i !== at) entries[`${SESSION_PREFIX}${i}.savig`] = saveSavig(d);
  });
  return zipSync(entries);
}

/** Reads saveSavigSession's output (or a plain .savig, as one document). A background document
 *  that fails to load is dropped; the active one's errors propagate like loadSavig's. `order`
 *  gives each loaded document's position in the saved session. */
export function loadSavigSession(bytes: Uint8Array): { docs: SavigFile[]; active: number; order: number[] } {
  const front = loadSavig(bytes);
  let entries: Record<string, Uint8Array> = {};
  const readMeta = (): { count?: unknown; active?: unknown } | null => {
    try {
      entries = unzipSync(bytes);
      const raw = entries[SESSION_ENTRY];
      return raw ? (JSON.parse(strFromU8(raw)) as { count?: unknown; active?: unknown }) : null;
    } catch {
      return null;
    }
  };
  const meta = readMeta();
  const count = typeof meta?.count === 'number' && Number.isInteger(meta.count) ? Math.min(meta.count, 50) : 1;
  const active = typeof meta?.active === 'number' && Number.isInteger(meta.active) && meta.active >= 0 && meta.active < count ? meta.active : 0;
  if (count <= 1) return { docs: [front], active: 0, order: [0] };
  const docs: SavigFile[] = [];
  const order: number[] = [];
  let frontAt = 0;
  for (let i = 0; i < count; i++) {
    if (i === active) {
      frontAt = docs.length;
      docs.push(front);
      order.push(i);
      continue;
    }
    const nested = entries[`${SESSION_PREFIX}${i}.savig`];
    if (!nested) continue;
    try {
      docs.push(loadSavig(nested));
      order.push(i);
    } catch {
      // a damaged background document is skipped
    }
  }
  return { docs, active: frontAt, order };
}
