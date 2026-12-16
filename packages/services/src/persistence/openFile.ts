import { strFromU8 } from 'fflate';
import { SavigLoadError } from '../errors';
import { base64ToBytes } from '../bytes';
import type { AssetBinaries } from '../export/buildBundle';
import { loadSavig, type SavigFile } from './savig';
import { migrateProjectWithReport } from './migrate';
import { importDotLottie, isDotLottieArchive } from '../import/lottie/dotLottie';
import { importLottie, type LottieImportResult } from '../import/lottie/importLottie';
import { importFla, isFlaArchive, type XflImportResult } from '../import/xfl/importXfl';
import { importPsd, isPsd, type PsdImportResult } from '../import/psd/importPsd';

export type OpenedFile =
  | { kind: 'project'; file: SavigFile }
  | { kind: 'plain-svg'; source: string }
  /** A Lottie animation (JSON or dotLottie), converted to a new project (roadmap 16). */
  | { kind: 'lottie'; result: LottieImportResult }
  /** An Animate document (.fla, CS5 or later), converted to a new project (roadmap 18). */
  | { kind: 'animate'; result: XflImportResult }
  /** A Photoshop document (.psd / .psb), converted to a new project (roadmap 19). */
  | { kind: 'photoshop'; result: PsdImportResult };

/** True when parsed JSON looks like a Lottie animation: an object with a `layers` list and a
 *  stage size. */
export function isLottieData(data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const o = data as Record<string, unknown>;
  return Array.isArray(o.layers) && 'w' in o && 'h' in o;
}

/** Lottie JSON text, parsed, or undefined when the text is not a Lottie animation. */
function lottieJson(source: string): unknown {
  if (!/^\s*\{/.test(source)) return undefined;
  try {
    const data: unknown = JSON.parse(source);
    return isLottieData(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

/** Sniff open-dialog bytes: .savig zip, a Photoshop .psd, an Animate .fla, a Lottie (.json or .lottie), an SVG with an embedded savig project (round-trip
 *  export), or a plain SVG the caller may wrap as an asset. Version gating for embedded
 *  projects is migrateProject — identical to the .savig path. */
export function loadProjectOrSvg(bytes: Uint8Array): OpenedFile {
  if (isPsd(bytes)) return { kind: 'photoshop', result: importPsd(bytes) };
  // A Flash CS4-or-older .fla (an OLE compound file): importFla refuses it with what to do.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return { kind: 'animate', result: importFla(bytes) };
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    if (isDotLottieArchive(bytes)) return { kind: 'lottie', result: importDotLottie(bytes) };
    if (isFlaArchive(bytes)) return { kind: 'animate', result: importFla(bytes) };
    return { kind: 'project', file: loadSavig(bytes) };
  }

  const source = strFromU8(bytes);
  const lottie = lottieJson(source);
  if (lottie !== undefined) return { kind: 'lottie', result: importLottie(lottie) };
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.tagName.toLowerCase() !== 'svg') {
    throw new SavigLoadError('File is neither a .savig archive, a Lottie animation nor an SVG document.');
  }

  const meta = doc.querySelector('metadata[data-savig-source="project"]');
  if (!meta) return { kind: 'plain-svg', source };

  let payload: { project?: unknown; audio?: Record<string, string> };
  try {
    payload = JSON.parse(meta.textContent ?? '');
  } catch {
    throw new SavigLoadError('Embedded Savig project data is corrupt.');
  }
  const { project, report } = migrateProjectWithReport(payload.project);
  const binaries: AssetBinaries = {};
  const audio = payload.audio;
  if (audio !== undefined) {
    if (typeof audio !== 'object' || audio === null || Array.isArray(audio)) {
      throw new SavigLoadError('Embedded Savig project data is corrupt.');
    }
    try {
      for (const [id, b64] of Object.entries(audio)) binaries[id] = base64ToBytes(b64);
    } catch {
      throw new SavigLoadError('Embedded Savig project data is corrupt.');
    }
  }
  return { kind: 'project', file: { project, binaries, versionReport: report } };
}
