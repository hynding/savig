# Break Apart and Distribute to Layers (roadmap 16, item 3.2)

## Goal

Flash's Modify › Break Apart (Ctrl+B) and Distribute to Layers (Ctrl+Shift+D), the classic way
to take a title or a symbol apart and animate its pieces.

## Break Apart

One level per use, per selected object:

| Selected | Becomes |
| --- | --- |
| Group | Its children, with the group transform baked in (same as Ungroup) and stacked where the group was. |
| Symbol instance | A group with the instance's id, transform, animation, filters and blend, holding independent copies of the symbol's objects (drawings and texts get their own assets, ids are remapped `inst-child`, masks / text paths / skins / boolean operands inside follow the new ids). Nested instances stay instances. |
| Text of 2+ characters | One text per non-blank character, named after its letter, each drawn exactly where it was. |
| One-character text | A filled outline drawing with the same id, transform and animation. |

Edge rules:

- Groups don't composite opacity (only instances do), so the instance's static opacity moves
  onto the copies directly inside; an opacity *animation* on the instance is dropped with a note.
- Instance timing (`symbolTime`, time-remap track, freeze first frame), symbol clipping and
  9-slice don't carry over (noted). A button breaks apart into its Up state.
- Letter placement: without transform animation each letter's pivot moves to its centre; with
  transform animation every letter keeps the original pivot (anchor `a - d`) and its position
  (base, x/y keys, motion path, x/y drivers) shifts by `d`, which reproduces the motion exactly.
  The per-character text animator is dropped (noted).
- Skipped with a reason: frame-by-frame layers, bones, locked objects (or under a locked group),
  masks that are texts, texts on a path, plain drawings ("already a shape").

## Distribute to Layers

Each selected object moves out of its groups to the top level (one Layers row and timeline
each); a selected group distributes its children and goes away, and groups left empty go too.
Group transforms are baked in (an animated group at its first frame, noted). Moved objects land
just above the top-level group they came from, in their old order. Instances whose name is still
automatic ("Leaf", "Leaf 3", "Symbol 2") take their symbol's name. Objects inside frame-by-frame
layers or bones are skipped.

## Text metrics

`@savig/interaction` `textMeasure.ts` gains two registries next to the bbox measurer:

- `TextCharMeasurer`: the local x where each code point starts (plus the end). Browser:
  `getStartPositionOfChar` on a hidden SVG `<text>`, so letters land where the Stage drew them.
  Node: resvg (`@savig/core/node` `resvgCharStarts`): render the line with each character
  colour-coded, and each character alone at x = 0; the ink offset difference is the advance
  start. Fallback: the 0.6 em estimate.
- `TextOutliner`: filled outlines in text-local coordinates. Node: resvg's usvg dump turns text
  into paths (`resvgOutline`, `pathDToRings`). Browser: no glyph outlines are exposed for system
  fonts, so the React host renders the same `<text>` markup as an SVG image into a canvas at
  2-10x and traces it (`traceBitmap`), asynchronously, before calling the store
  (`breakApartSelected(outlines)`, keyed by `textOutlineKey`). Hosts without an outliner skip
  outlining with a toast.

## Surfaces

- Store `breakApartSelected(outlines?)`, `distributeSelectedToLayers()`; one undo step each
  ("Break apart", "Distribute to layers"); notes and skips are toasted.
- Commands `arrange.breakApart` (Mod+B, uses `CommandHost.breakApart` when the host has it) and
  `arrange.distributeToLayers` (Mod+Shift+D); both reach the desktop menu bar.
- Core `breakApart(project, ids, { toShapes })`, `distributeToLayers(project, ids)`;
  `installNodeTextMetrics()`. MCP `break_apart` (`toShapes`) and `distribute_to_layers`, in the
  current scene or symbol.

No model change: no format bump.
