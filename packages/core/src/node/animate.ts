// Read an Adobe Animate document from disk for the importer (roadmap 18): a .fla file, an XFL
// folder, or the folder's .xfl / DOMDocument.xml file. Folder reads are bounded.
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { MAX_FLA_BYTES, type AnimateSource } from '@savig/services';

const MAX_FILES = 20000;
const MAX_DEPTH = 16;

/** True for paths the Animate importer reads: .fla, .xfl, DOMDocument.xml or a folder holding one. */
export function isAnimatePath(p: string): boolean {
  if (/\.(fla|xfl)$/i.test(p) || /(^|[\\/])DOMDocument\.xml$/.test(p)) return true;
  try {
    return statSync(p).isDirectory() && statSync(path.join(p, 'DOMDocument.xml')).isFile();
  } catch {
    return false;
  }
}

/** The bytes of a .fla, or the files of an XFL folder by path inside it. */
export function readAnimateSource(p: string): AnimateSource {
  const st = statSync(p);
  if (st.isFile() && !/\.xfl$/i.test(p) && !/(^|[\\/])DOMDocument\.xml$/.test(p)) return new Uint8Array(readFileSync(p));
  const root = st.isDirectory() ? p : path.dirname(p);
  const files = new Map<string, Uint8Array>();
  let total = 0;
  const walk = (dir: string, rel: string, depth: number) => {
    if (depth > MAX_DEPTH) return;
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      const ls = lstatSync(full);
      if (ls.isSymbolicLink()) continue; // never follow links out of the folder
      const key = rel ? `${rel}/${name}` : name;
      if (ls.isDirectory()) walk(full, key, depth + 1);
      else if (ls.isFile()) {
        if (files.size >= MAX_FILES) throw new Error(`savig/core: the XFL folder holds more than ${MAX_FILES} files`);
        total += ls.size;
        if (total > MAX_FLA_BYTES) throw new Error(`savig/core: the XFL folder holds more than ${MAX_FLA_BYTES / (1024 * 1024)} MB`);
        files.set(key, new Uint8Array(readFileSync(full)));
      }
    }
  };
  walk(root, '', 0);
  return files;
}

/** The document's name from its path: the .fla / .xfl stem or the folder's name. */
export function animateName(p: string): string {
  const st = (() => {
    try {
      return statSync(p);
    } catch {
      return undefined;
    }
  })();
  const base = st?.isDirectory() ? path.basename(path.resolve(p)) : /DOMDocument\.xml$/.test(p) ? path.basename(path.dirname(path.resolve(p))) : path.basename(p);
  return base.replace(/\.(fla|xfl)$/i, '');
}
