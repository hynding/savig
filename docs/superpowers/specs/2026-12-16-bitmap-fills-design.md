# Bitmap fills (roadmap 18, item 2b)

## Goal
Animate's bitmap fill: paint a shape's fill with a library picture, tiled.

## Model
`VectorStyle.fillBitmap?: { imageId, x?, y?, rotation?, scale? }` (format 13.8.0, a stamp-only
minor: older 13.x builds ignore it and paint the plain fill). The picture tiles in the shape's
local space at its natural size, then `translate(x y) rotate(r) scale(s)`. Defaults (0, 0, 0, 1)
are never stored. A bitmap fill wins over `fill`, `fillGradient` and fill color/gradient tracks.
It is static (not keyed). A missing picture falls back to the plain fill everywhere.
`sanitizeBitmapFills` drops malformed fills and fills whose picture is not in the file.

## Rendering
`bitmapFillToSvg` writes `<pattern patternUnits="userSpaceOnUse">` holding an `<image>` (with
`image-rendering="pixelated"` when the picture's smoothing is off), under the same
`savig-grad-<renderId>-fill` id a gradient fill uses, so shape markup and SMIL/CSS sampling need
no new case. The runtime treats a resolved bitmap fill like a gradient: no color or gradient track
writes the fill. The editor Stage draws the same pattern (`BitmapPatternEl`). Node rasters go
through resvg, which supports patterns. Lottie can't tile a picture: it warns and draws the plain
fill.

## Library
A bitmap fill counts as a use of its picture (use counts, Select/Delete Unused refuses it), and
`libraryClosure` / `importLibraryItems` carry and remap the picture with a symbol.

## Editor
Inspector fill paint gains "bitmap" (disabled until the Library has a picture), then "Fill
picture", offset x/y, scale and rotation. Store `setBitmapFill(patch | null)` applies to every
selected shape in one undo step.

## Agents
In the painting agents slice: a core builder and MCP `set_bitmap_fill`, describe/validate.
