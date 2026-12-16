// My Library (roadmap 17, spec 2026-12-15-library-management): the personal library shared by every
// document on this machine. Loaded lazily from IndexedDB; every change saves it back. A small
// module-level store so the Library panel and the preview pane see the same copy.
import { useSyncExternalStore } from 'react';
import { createMyLibraryStore, emptyLibraryDocument, type LibraryDocument, type MyLibraryStore } from '@savig/services';
import { importLibraryItems, removeLibraryItems, type Project } from '@savig/engine';

let backing: MyLibraryStore | null = null;
let current: LibraryDocument | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Tests swap in a store (an in-memory IndexedDB, or a fake). */
export function setMyLibraryBacking(store: MyLibraryStore | null): void {
  backing = store;
  current = null;
  loading = null;
  emit();
}

function ensureLoaded(): void {
  if (current || loading) return;
  backing ??= createMyLibraryStore();
  loading = backing.load().then((doc) => {
    current = doc;
    loading = null;
    emit();
  });
}

function commit(next: LibraryDocument): void {
  current = next;
  emit();
  void (backing ??= createMyLibraryStore()).save(next);
}

export function useMyLibrary(): LibraryDocument | null {
  ensureLoaded();
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Copy items (with what they need, and their sounds) from a document into My Library. Returns
 *  how many were new. */
export function addToMyLibrary(source: { project: Project; binaries?: Record<string, Uint8Array> }, ids: string[]): number {
  const lib = current ?? emptyLibraryDocument();
  const r = importLibraryItems(lib.project, source.project, ids);
  const copied = [...r.idMap].filter(([from]) => !r.reused.includes(from));
  if (copied.length === 0) return 0;
  const binaries = { ...lib.binaries };
  for (const [from, to] of copied) if (source.binaries?.[from]) binaries[to] = source.binaries[from];
  commit({ project: r.project, binaries });
  return r.imported.filter((id) => copied.some(([, to]) => to === id)).length;
}

/** Remove an item from My Library (refused while another item there uses it). */
export function removeFromMyLibrary(ids: string[]): void {
  if (!current) return;
  const project = removeLibraryItems(current.project, ids);
  const keep = new Set(project.assets.map((a) => a.id));
  commit({ project, binaries: Object.fromEntries(Object.entries(current.binaries).filter(([id]) => keep.has(id))) });
}
