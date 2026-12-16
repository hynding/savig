// My Library (roadmap 17, spec 2026-12-15-library-management): a personal library on this machine,
// shared by every document. Stored as a .savig (project + sound binaries) in IndexedDB, which the
// desktop app keeps in its own profile. Never throws: a broken store is an empty library.
import { createProject, type Project } from '@savig/engine';
import { createAutosaveStore } from './autosave';
import { loadSavig, saveSavig } from './savig';
import type { AssetBinaries } from '../export/buildBundle';

export interface LibraryDocument {
  project: Project;
  binaries: AssetBinaries;
}

export interface MyLibraryStore {
  load(): Promise<LibraryDocument>;
  save(doc: LibraryDocument): Promise<void>;
}

export const MY_LIBRARY_NAME = 'My Library';

export function emptyLibraryDocument(): LibraryDocument {
  return { project: createProject({ name: MY_LIBRARY_NAME }), binaries: {} };
}

export function createMyLibraryStore(factory?: IDBFactory): MyLibraryStore {
  let store: ReturnType<typeof createAutosaveStore> | null = null;
  const get = () => (store ??= createAutosaveStore(factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : (undefined as unknown as IDBFactory)), 'savig-my-library'));
  return {
    async load() {
      try {
        const bytes = await get().load();
        if (!bytes) return emptyLibraryDocument();
        const { project, binaries } = loadSavig(bytes);
        return { project, binaries };
      } catch {
        return emptyLibraryDocument();
      }
    },
    async save(doc) {
      try {
        await get().save(saveSavig({ project: doc.project, binaries: doc.binaries }));
      } catch {
        /* best effort */
      }
    },
  };
}
