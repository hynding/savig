# Pencil tool (roadmap 16, item 3.1)

## Goal

A Flash-style Pencil: draw a freehand line and get a clean stroke path back. Three modes:

- **Straighten**: straight segments. A closed loop that is close to an oval becomes an ellipse
  (a circle when the radii are within 12%), three corners a triangle, four near-right corners a
  rectangle (level when its edges are within 8° of the axes, otherwise at the drawn tilt). An open
  two-point stroke within 6° of a multiple of 45° snaps to it. Shape recognition can be turned off
  (agents: `recognizeShapes: false`).
- **Smooth**: a few clean cubic Béziers. The line is resampled at half the tolerance, split at
  sharp corners (a turn over 75° across a short arc), each corner-to-corner run is relaxed
  (Laplacian, ends fixed) and fitted with Schneider's least-squares algorithm. Handles that would
  cross, run backwards or outgrow the chord fall back to a third of the chord.
- **Ink**: a fine Ramer–Douglas–Peucker pass that keeps the hand-drawn wobble.

A stroke that ends near its start (within max(8 px, 8% of its length)) is closed.

## Design

- `engine/src/pencil.ts`: `pencilStroke(points, { mode, tolerance?, recognizeShapes? })` →
  `{ path, shape }` where `shape` is `freehand | curve | line | polyline | polygon | triangle |
  rectangle | ellipse | circle`. Pure, shared by the editor and agents. Default tolerances: ink
  0.75 px, smooth 3 px, straighten 6 px.
- The result is an ordinary vector `path` asset, so nothing new is stored: no format change, and
  every renderer and exporter already handles it.
- Editor: `ToolMode` `pencil`, shortcut **D** (`tool.pencil`), toolbar button after Line. The
  options bar shows Mode, Width and Color (store `pencilMode` / `pencilWidth` / `pencilColor`,
  defaults smooth / 2 / black). The ui-core `makePencilToolController` previews the raw line in the
  Stage's freehand preview path; on release the store's `addPencilStroke` cleans it up and adds a
  round-capped, unfilled stroke (one "Draw pencil stroke" undo step). The new stroke is selected
  and the Pencil stays active, so you can keep drawing. A press on an existing drawing starts a
  stroke too.
- Agents: core `pencilPath(project, { points, mode, tolerance, recognizeShapes, stroke,
  strokeWidth, fill, id, name })` (fill applies only to a closed result) and MCP `pencil_path`,
  which also takes `layerId` + `time` to draw into a frame-by-frame key.

## Not in scope

Rotated-ellipse recognition, arc recognition for open strokes, pressure-varying width (the Brush
does that), and a DSL field (agents can pass the result path to the DSL as a `path`).
