// Input checks for IPC calls from the page. Pure (no Electron import) so they are unit-tested.
// The page is our own code, but a main process trusts nothing it is sent.
import path from 'node:path';
import type { DesktopConfirmOptions, DesktopFileFilter } from '../../../packages/services/src/platform/desktopBridge';

const MAX_FILTERS = 16;
const MAX_TEXT = 2000;

/** Keeps well-formed filters only: a short name and plain extensions (or '*'). Falls back to All Files. */
export function sanitizeFilters(input: unknown): DesktopFileFilter[] {
  const out: DesktopFileFilter[] = [];
  if (Array.isArray(input)) {
    for (const f of input.slice(0, MAX_FILTERS)) {
      if (!f || typeof f !== 'object') continue;
      const { name, extensions } = f as { name?: unknown; extensions?: unknown };
      if (typeof name !== 'string' || !Array.isArray(extensions)) continue;
      const exts = extensions.filter((e): e is string => typeof e === 'string' && /^(\*|[a-z0-9]{1,10})$/i.test(e));
      if (exts.length) out.push({ name: name.slice(0, 80), extensions: exts });
    }
  }
  return out.length ? out : [{ name: 'All Files', extensions: ['*'] }];
}

/** A bare file name for the Save dialog: no folders, no control characters, never empty. */
export function sanitizeSuggestedName(input: unknown): string {
  const raw = typeof input === 'string' ? input : '';
  // eslint-disable-next-line no-control-regex
  const base = path.basename(raw.replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200);
  return base && base !== '.' && base !== '..' ? base : 'Untitled';
}

export function isBytes(input: unknown): input is Uint8Array {
  return input instanceof Uint8Array;
}

export function sanitizeConfirm(input: unknown): Required<DesktopConfirmOptions> {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const text = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.slice(0, MAX_TEXT) : fallback);
  return {
    message: text(o.message, 'Are you sure?'),
    detail: text(o.detail, ''),
    confirmLabel: text(o.confirmLabel, 'OK').slice(0, 40),
    cancelLabel: text(o.cancelLabel, 'Cancel').slice(0, 40),
  };
}

/** A backup file name for saveFileTo: a bare `*.savig` name (no folders, no dot-files), or null. */
export function sanitizeBackupName(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 200) return null;
  if (!/^[^/\\:*?"<>|]+\.savig$/i.test(input) || input.startsWith('.')) return null;
  if ([...input].some((c) => c.charCodeAt(0) < 0x20)) return null;
  return input;
}

/** Most files one folder save may write (a long frame sequence). */
export const MAX_FOLDER_FILES = 10_000;

/** Files for saveFilesToFolder: bare, unique, visible names (no folders, no dot-files) with byte
 *  contents, within the count and total-size limits. Throws on anything else. */
export function sanitizeFolderFiles(input: unknown, maxBytes: number): Array<{ name: string; bytes: Uint8Array }> {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_FOLDER_FILES) throw new Error('saveFilesToFolder: files must be a non-empty list');
  const seen = new Set<string>();
  let total = 0;
  return input.map((f) => {
    const o = (f && typeof f === 'object' ? f : {}) as { name?: unknown; bytes?: unknown };
    const name = typeof o.name === 'string' ? o.name : '';
    // eslint-disable-next-line no-control-regex
    if (!name || name.length > 200 || name.startsWith('.') || /[/\\:*?"<>|\u0000-\u001f]/.test(name) || seen.has(name.toLowerCase())) {
      throw new Error(`saveFilesToFolder: bad file name ${JSON.stringify(name).slice(0, 60)}`);
    }
    if (!isBytes(o.bytes)) throw new Error('saveFilesToFolder: bytes must be a Uint8Array');
    total += o.bytes.byteLength;
    if (total > maxBytes) throw new Error('saveFilesToFolder: too much data');
    seen.add(name.toLowerCase());
    return { name, bytes: o.bytes };
  });
}
