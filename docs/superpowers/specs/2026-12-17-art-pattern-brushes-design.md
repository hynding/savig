# Art and pattern brushes (roadmap 20, items 11–12)

Animate and Illustrator can draw a stroke with a drawing instead of a line: an **art brush**
stretches one copy of the drawing along the whole path, a **pattern brush** repeats copies end to
end. Savig adds both as a property of a drawing's stroke.

## Model

`VectorStyle.strokeBrush?: { assetId, mode: 'art' | 'pattern', scale?, spacing?, flip? }`, path
shapes only (a rect or ellipse becomes a path when it gets a brush, as with width profiles).

- `assetId` is a library symbol (or a drawing). Its vector shapes at the first frame, in the
  symbol's own space, are the brush. They keep their own fill and stroke colours; a gradient or
  bitmap fill paints as its plain colour.
- The drawing's left-to-right runs along the path; its vertical middle sits on the path. `scale`
  (default 1, 0.01..100) sizes it across the path (and, for pattern, along it); `flip` mirrors
  it across the path.
- **Art:** one copy, stretched to the path's length.
- **Pattern:** copies `width × scale + spacing` long; the count is rounded to fit and each copy
  is stretched a little so whole copies fill the path. At most 400 copies.
- A missing drawing draws the plain stroke (validate warns). Absent = a plain stroke (parity).
- A brush wins over a width profile; the stroke's own colour, width, dashes, trim and stroke
  scale mode do not apply while it is on.
- FORMAT 13.19.0 (minor: older 13.x builds draw the plain stroke). `sanitizeStrokeBrush` drops
  malformed brushes and clamps the numbers.

## Geometry (`engine/geom/artBrush.ts`)

`brushSource(assets, id)` flattens the drawing into pieces (polylines + paint), densified so a
bent copy follows curves, cached per asset list. `brushStrokeDs(path, brush, source)` maps each
piece point (x along, y across) to the path's arc length and normal, giving one `d` per piece
with the same vertex count every frame (animated paths interpolate in SMIL / CSS).
`brushStrokeSvg` wraps them in `<g data-savig-brush>`.

## Rendering

- The shape keeps its fill as the wrapper's first child, `stroke="none"`; the brush group follows.
- Stage (React), static SVG / exported HTML / Node raster (`renderDocument`), runtime
  (`FrameItem.brushD` when the path changes; `applyFrameToNodes` updates the pieces), SMIL and
  CSS (animate each piece's `d`). Lottie warns and draws the plain stroke.

## Editor (slice 1)

Inspector, stroke rows: **brush** (plain stroke or any non-button library symbol), **brush mode**
(art / pattern), **brush scale**, **brush spacing** (pattern), **flip brush**. Store
`setStrokeBrush(brush | null)` → engine `applyStrokeBrush` (refuses: not a drawing, locked, live
boolean, no stroke, animated size, bad brush, drawing with nothing to draw, its own drawing).
One undo step.

## Agents (slice 2)

- Core `setStrokeBrush(project, id, { symbol, mode?, scale?, spacing?, flip? } | null, { time? })`
  (fails loud: no object, no symbol, bad mode, scale ≤ 0, negative spacing, its own drawing).
- `describe` prints `brush <mode> "<id>" (<name> | missing) scale= spacing= flipped`.
- `validate` warns `stroke-brush-missing` for a brush whose symbol is gone or unusable, or that
  sits on a rect / ellipse.
- DSL: `style.strokeBrush` compiles and decompiles as-is.
- MCP `set_stroke_brush` (id, symbol | null, mode, scale, spacing, flip, time).
- A plain library drawing (not only a symbol) works as a brush too.
