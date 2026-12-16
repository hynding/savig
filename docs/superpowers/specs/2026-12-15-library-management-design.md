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

## Later slices

16/17 Open External Library (another .savig's library, import items with what they need) and a
personal My Library across documents. 17/17 agents: core, describe use counts, MCP tools.
