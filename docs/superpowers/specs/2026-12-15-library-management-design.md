# Library management (roadmap 17, 15–17/17)

Animate's Library panel tools, for Savig's Library (imported SVGs, bitmaps, sounds, data tables and
symbols). Compared with AniCraft ADR 0050 (library) and Animate's Library panel.

## Model

One new optional field: `ImageAsset.smoothing?: false` (format **13.6.0**). Absent = smoothed, the
same bytes as before. `false` draws enlarged pixels sharp: `<image image-rendering="pixelated">` in
the Stage, preview, HTML and SVG exports; Node renders map it to resvg's `optimizeSpeed`; Lottie
can't, so it warns. `sanitizeImages` keeps only `false`.

## Engine (`engine/src/library.ts`)

- `libraryUseCounts(project)`: per library item, the objects placing it (timeline and inside every
  symbol), audio clips playing it and drivers reading it.
- `unusedLibraryItems(project)`: items nothing on the timeline reaches. Reachability goes through
  symbols, so an item only an unused symbol uses is unused too (deleting that symbol would orphan it).
- `deleteLibraryItems(project, ids)`: only unused ones (else it throws naming the item in use); the
  shape and text assets only deleted symbols held go too.
- `duplicateSymbol(project, id)`: "<name> copy" (unique), next to the original, same folder; its own
  copies of the shapes and text inside; nested symbols, bitmaps and SVGs stay shared. Object ids are
  kept (they are scoped to their symbol, and instances prefix them).
- `createEmptySymbol(project, opts)`: "Symbol", "Symbol 2" …
- `replaceBitmap(project, id, image)`: new pixels in place, every use updates; pixel pivots rescale
  so they keep their place in the box.
- `setBitmapSmoothing(project, id, on)`.

## Editor

- Store (`librarySlice.ts`): `duplicateSymbol`, `newSymbol` (opens it for editing), `deleteUnusedItems`
  (toast with the count), `replaceBitmap`, `setBitmapSmoothing`, `swapBitmap(objectId, imageId)`
  (Swap Bitmap, like Swap Symbol). One undo step each.
- Library panel: a search box, a sort (library order, name, kind, most used), an "Unused (n)" filter
  and Delete Unused; a use count beside every item and unused items dimmed; ⧉ Duplicate on symbols;
  + New Symbol. While searching or filtering, folders open and show only matches (a folder whose
  name matches keeps all its contents). `libraryView` in ui-core does the narrowing so Svelte can
  reuse it.
- Preview pane: the last hovered or focused item: picture, kind, size, uses; bitmaps get Smooth and
  Replace…; symbols get Edit and Duplicate.
- Inspector, bitmap objects: "smoothing" and "swap bitmap".

## Other libraries (16/17)

- `libraryClosure(project, ids)`: what items need (shapes, text, bitmaps, SVGs, nested symbols, data
  tables inside symbols).
- `importLibraryItems(target, source, ids, { folderId })`: copies the closure. An asset already in the
  target with the same id and content is reused; a clashing id gets a new one (references inside
  copied symbols, drivers included, follow); clashing item names get " 2". Asked-for items land in
  the folder; what they pull in lands at the root. The caller copies sound bytes along `idMap`.
- `removeLibraryItems(project, ids)`: for a library with no timeline; refuses an item another item
  uses.
- Store `importFromLibrary(source, ids, folderId?)`: one undo step, sounds included, a toast
  ("Imported 1 item (+2 used inside)" / "Already in this library.").
- **Open Library…** (Library panel) reads another .savig read-only and lists its items flat by name
  (folder path in the tooltip), each with Import; "+ My Library" copies them all into My Library.
- **My Library**: a personal library shared by every document on this computer, stored as a .savig
  in IndexedDB (`savig-my-library`; the desktop app keeps it in its profile). Add items from the
  preview pane ("Add to My Library"); import or remove them in the My Library section; Export… saves
  it as a .savig to share or back up, which Open Library… reads on another machine.

## Agents (17/17)

- core `library.ts`: `listLibrary` (uses, unused, folder path, sharp bitmaps; query / kind /
  unusedOnly / sort), `deleteUnusedItems` (all or given unused ids), `duplicateSymbol`, `newSymbol`,
  `replaceBitmap` (data URL or bytes), `setBitmapSmoothing`, `swapBitmap`, `importLibraryFrom`.
- describe: `Unused library items (n): "A", "B" …`.
- ShortDoc: `image.smoothing: false` (round-trips).
- MCP: `list_library`, `delete_unused_items` (`dryRun`), `duplicate_symbol`, `new_symbol`,
  `set_bitmap` (smoothing, replace from `path` / `dataUrl`), `swap_bitmap`, `import_library_items`
  (lists another .savig's library without `ids`; imports with sounds). File reads go through the
  folder sandbox.
