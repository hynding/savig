// The crash-recovery draft on disk (Roadmap 14 slice 6): userData/recovery/draft.savig plus a
// small draft.json naming the file it belongs to. Writes go to a temp file and are renamed into
// place, so a crash mid-write never leaves a torn draft.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface RecoveryMeta {
  file?: { name: string; path: string };
  dirty: boolean;
  /** Every open document's file and unsaved state, in tab order (roadmap 19). */
  docs?: Array<{ file?: { name: string; path: string }; dirty: boolean }>;
}

const MAX_DOCS = 50;

function parseFile(raw: unknown): { name: string; path: string } | undefined {
  const f = raw as { name?: unknown; path?: unknown } | null | undefined;
  return f && typeof f === 'object' && typeof f.name === 'string' && typeof f.path === 'string' && path.isAbsolute(f.path)
    ? { name: f.name.slice(0, 200), path: f.path }
    : undefined;
}

export function parseRecoveryMeta(json: string): RecoveryMeta {
  try {
    const v = JSON.parse(json) as { file?: unknown; dirty?: unknown; docs?: unknown };
    const file = parseFile(v.file);
    const docs = Array.isArray(v.docs)
      ? v.docs.slice(0, MAX_DOCS).map((d) => {
          const o = (d ?? {}) as { file?: unknown; dirty?: unknown };
          const f = parseFile(o.file);
          return { ...(f ? { file: f } : {}), dirty: o.dirty !== false };
        })
      : undefined;
    return { ...(file ? { file } : {}), dirty: v.dirty !== false, ...(docs ? { docs } : {}) };
  } catch {
    return { dirty: true };
  }
}

async function writeAtomic(target: string, data: Uint8Array | string): Promise<void> {
  const tmp = `${target}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, target);
}

export function recoveryStore(dir: string) {
  const draftPath = path.join(dir, 'draft.savig');
  const metaPath = path.join(dir, 'draft.json');
  return {
    async write(bytes: Uint8Array, meta: RecoveryMeta): Promise<void> {
      await mkdir(dir, { recursive: true });
      // Meta first: a draft never outlives the file name it was written for.
      await writeAtomic(metaPath, JSON.stringify(meta));
      await writeAtomic(draftPath, bytes);
    },
    async read(): Promise<{ bytes: Uint8Array; meta: RecoveryMeta } | null> {
      try {
        const bytes = new Uint8Array(await readFile(draftPath));
        let meta: RecoveryMeta = { dirty: true };
        try {
          meta = parseRecoveryMeta(await readFile(metaPath, 'utf8'));
        } catch {
          /* draft without meta: an unsaved, untitled project */
        }
        return { bytes, meta };
      } catch {
        return null;
      }
    },
  };
}
