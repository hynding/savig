import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createSymbolAsset } from '@savig/engine';
import { createAutosaveStore } from './autosave';
import { createMyLibraryStore, MY_LIBRARY_NAME } from './myLibrary';

describe('My Library store (roadmap 17)', () => {
  it('starts empty, saves and loads items with their sounds', async () => {
    const factory = new IDBFactory();
    const store = createMyLibraryStore(factory);
    const empty = await store.load();
    expect(empty.project.meta.name).toBe(MY_LIBRARY_NAME);
    expect(empty.project.assets).toEqual([]);
    const project = { ...empty.project, assets: [createSymbolAsset({ id: 'S', name: 'Star' }), { id: 'snd', kind: 'audio', name: 'Beep', mimeType: 'audio/wav' } as never] };
    await store.save({ project, binaries: { snd: new Uint8Array([1, 2, 3]) } });
    const again = await createMyLibraryStore(factory).load();
    expect(again.project.assets.map((a) => a.id)).toEqual(['S', 'snd']);
    expect(Array.from(again.binaries.snd)).toEqual([1, 2, 3]);
  });

  it('a broken store loads as an empty library', async () => {
    const factory = new IDBFactory();
    await createAutosaveStore(factory, 'savig-my-library').save(new Uint8Array([1, 2, 3]));
    expect((await createMyLibraryStore(factory).load()).project.assets).toEqual([]);
  });
});
