// dotLottie import (roadmap 16, spec 2026-12-14-lottie-import): a `.lottie` file is a zip holding
// `manifest.json`, one or more animations (`animations/<id>.json`, or `a/<id>.json` in dotLottie 2)
// and the images they link to (`images/…` or `i/…`). The first animation the manifest lists is
// imported; its linked images are read from the archive.
import { unzipSync } from 'fflate';
import { LottieImportError } from '../../errors';
import { importLottie, type LottieImportOptions, type LottieImportResult } from './importLottie';

/** Largest archive content read, in bytes (all entries together, uncompressed). */
export const MAX_DOTLOTTIE_BYTES = 64 * 1024 * 1024;

/** True when the bytes start like a zip archive (a dotLottie file) rather than JSON text. */
export function isDotLottie(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** True when a zip holds a dotLottie animation and no Savig project. Only the entry names are
 *  read (the filter declines every entry, so nothing is inflated). */
export function isDotLottieArchive(bytes: Uint8Array): boolean {
  const names: string[] = [];
  try {
    unzipSync(bytes, { filter: (f) => (names.push(f.name), false) });
  } catch {
    return false;
  }
  if (names.includes('project.json')) return false;
  return names.some((n) => n === 'manifest.json' || /^(animations|a)\/[^/]+\.json$/.test(n));
}

export function importDotLottie(bytes: Uint8Array, opts: Omit<LottieImportOptions, 'files'> = {}): LottieImportResult {
  let total = 0;
  let tooBig = false;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_DOTLOTTIE_BYTES) tooBig = true;
        return !tooBig && !f.name.endsWith('/');
      },
    });
  } catch {
    throw new LottieImportError('The .lottie file is not a readable archive.');
  }
  if (tooBig) throw new LottieImportError(`The .lottie file holds more than ${MAX_DOTLOTTIE_BYTES / (1024 * 1024)} MB.`);
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(entries)) files.set(name.replace(/^\/+/, ''), data);
  const text = (b: Uint8Array) => new TextDecoder().decode(b);

  let animation: Uint8Array | undefined;
  const manifest = files.get('manifest.json');
  if (manifest) {
    try {
      const m = JSON.parse(text(manifest)) as { animations?: { id?: unknown }[] };
      const id = m.animations?.find((a) => typeof a?.id === 'string')?.id as string | undefined;
      if (id) animation = files.get(`animations/${id}.json`) ?? files.get(`a/${id}.json`);
    } catch {
      // A broken manifest: fall back to the first animation in the archive.
    }
  }
  animation ??= [...files.entries()].find(([n]) => /^(animations|a)\/[^/]+\.json$/.test(n))?.[1];
  if (!animation) throw new LottieImportError('The .lottie file has no animation in it.');
  return importLottie(text(animation), { ...opts, files });
}
