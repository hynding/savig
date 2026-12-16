# Plan: Soften Fill Edges and the Ink Bottle (roadmap 19, 6/17)

1. engine `shapeModify.ts`: `softenFillEdges(project, id, { distance, steps, direction }, time)`:
   nested levels (core … outermost) from `expandFillRings`; each band = outer level's rings plus
   the inner level's as holes (even-odd), a new object cloned from the shape (behaviours,
   drivers, mask flag, notes and tags dropped) with opacity × (1 − k/(steps+1)), stacked just
   above it; an inset also shrinks the core. Stage-pixel distances.
2. engine `inkBottle.ts`: `applyInkBottle(project, id, { color, width, keyAt })` for vector and
   text: forks a shared asset, sets stroke + width, drops stroke gradient / swatch links,
   auto-key or an animated stroke colour writes a colour keyframe.
3. store: `softenFillEdges(opts)` over the selection (assets first, then scope objects, so it
   works inside symbols), `inkBottleAt(id)`, `inkColor` / `inkWidth` + setters, tool
   `inkBottle` (usable in symbol edit).
4. ui-core: `tool.inkBottle` (F), `shape.soften` command, shape dialogs take several fields
   (`softenDialogOptions`), options bar kind `inkBottle`.
5. React: Ink Bottle toolbar button + icon (toolbar gap 2 px so 23 tools fit at 1280 px), Ink
   options (colour, width), Stage press routes to `inkBottleAt`, ShapeDialog fields.
6. Tests: engine `inkBottle.test.ts`, soften cases in `shapeModify.test.ts`, ui-core
   `shapeDialog.test.ts`, e2e `ink-bottle-soften.spec.ts`.
