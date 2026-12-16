# Other libraries, slice 2 (roadmap 17, 16/17)

Spec: `specs/2026-12-15-library-management-design.md` (Other libraries).

1. engine `libraryClosure`, `importLibraryItems`, `removeLibraryItems` + tests.
2. store `importFromLibrary` (binaries along `idMap`) + test.
3. services `myLibrary.ts` (IndexedDB via `createAutosaveStore(factory, dbName)`) + tests.
4. ui-core `libraryItemRows`; React `OtherLibrary`, `useMyLibrary`, Library panel Open Library… and
   My Library, preview "Add to My Library"; `e2e/other-libraries.spec.ts`.
