# Symmetry brush and Deco fills (roadmap 20, items 9–10)

## Symmetry brush (slice 1)

Animate's Symmetry Brush paints mirrored or rotated copies of a stroke as you draw. Savig adds it
as a mode of the existing Brush, so smoothing, tapers, pressure and brush presets all apply.

- **Modes:** Mirror (reflect across a line through the centre, default vertical, any angle),
  Rotate (N copies round the centre, 2..24, the drawn stroke included), Kaleidoscope (N turns,
  each paired with its mirror image: 2N strokes).
- **Geometry** (`engine/symmetry.ts`): `symmetryMaps` (rigid maps, identity first),
  `symmetryStrokes` (the raw points under each map; extra fields such as pressure ride along),
  `symmetryGuideLines` (the mirror line or spokes the editor draws). Every copy is the raw stroke
  under a rigid map, then smoothed and outlined like a single stroke.
- **Editor:** Brush options bar gains Symmetry (Off / Mirror / Rotate / Kaleidoscope), Copies,
  Angle and "Centre artboard". The centre defaults to the artboard centre; Alt+click with the
  Brush moves it. Dashed guide lines and a centre ring show while the Brush is active. The live
  preview draws every copy. Settings are editor state (`brushSymmetry`), never saved in documents.
- **Commit:** `addBrushStrokes(strokes, 'Symmetry')` adds every copy in one commit and one undo
  step, grouped as "Symmetry" (the group is selected). In a frame-by-frame key the copies stay
  loose drawings in the key. With symmetry off the Brush commits exactly as before (parity).
- **Agents:** core `brushSymmetric(project, { …brush input, symmetry: { mode, cx, cy, copies,
  angle } })` returns the group id and stroke ids; MCP `brush_path` takes the same `symmetry`
  object. No file-format change: the result is ordinary paths in a group.

## Deco fills (slice 2)

See the slice-2 plan.
