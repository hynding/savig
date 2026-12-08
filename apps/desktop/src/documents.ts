// Pure helpers for document handling in the main process (recent files, launch arguments, the
// paths the page may write). No Electron import, so they are unit-tested in Node.
import path from 'node:path';

export const MAX_RECENT = 10;

/** Moves `filePath` to the front of the recent list, without duplicates, capped at `max`. */
export function addRecent(list: readonly string[], filePath: string, max = MAX_RECENT): string[] {
  const key = normalizeKey(filePath);
  return [filePath, ...list.filter((p) => normalizeKey(p) !== key)].slice(0, max);
}

export function removeRecent(list: readonly string[], filePath: string): string[] {
  const key = normalizeKey(filePath);
  return list.filter((p) => normalizeKey(p) !== key);
}

/** Reads the stored recent list defensively: absolute string paths only, at most `max`. */
export function parseRecent(json: string, max = MAX_RECENT): string[] {
  try {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value.filter((p): p is string => typeof p === 'string' && path.isAbsolute(p)).slice(0, max);
  } catch {
    return [];
  }
}

/** The .savig file in a launch command line, if any (Windows/Linux double-click, Open With,
 *  or a second launch). Flags and the app path itself are skipped. */
export function findDocumentArg(argv: readonly string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (arg.startsWith('-')) continue;
    if (/\.savig$/i.test(arg)) return path.resolve(arg);
  }
  return null;
}

/** Paths the page may write to without a dialog: files the user picked or opened this session. */
export class GrantedPaths {
  private readonly keys = new Set<string>();

  grant(filePath: string): void {
    this.keys.add(normalizeKey(filePath));
  }

  has(filePath: string): boolean {
    return typeof filePath === 'string' && path.isAbsolute(filePath) && this.keys.has(normalizeKey(filePath));
  }
}

/** Case-insensitive on Windows and macOS (their default file systems), exact elsewhere. */
function normalizeKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' || process.platform === 'darwin' ? resolved.toLowerCase() : resolved;
}
