# Edit Multiple Frames (roadmap 16, item 3.3)

## Goal

Flash's Edit Multiple Frames: see the drawings of a range of frame-by-frame frames at once, at full
strength, and select and transform them together (move a whole hand-drawn walk cycle, scale it
up) instead of redrawing frame by frame.

## Editor

- Timeline header: a **Multi-frame** toggle next to Onion. On, it shows a frame range (First frame /
  Last frame, 1-based, inclusive; default every frame of the timeline being edited) and a
  **Select all** button.
- `EditorState.multiFrame: { first, last } | null` is transient (a new or opened document turns it
  off). `setEditMultipleFrames(on)`, `setMultiFrameRange(first, last)` (rounded, clamped to >= 1,
  ordered), `selectFramesInRange()` (the unlocked, visible direct children of every frame layer in
  the active scope whose key is exposed somewhere in the range; the whole timeline when the mode
  is off; a toast when there are none).
- Stage: after the normal paint (`applyFrame`), `revealMultiFrame` sets `visibility="visible"` on
  every render leaf whose owner is a frame drawing in range (and not hidden). Those drawings are
  then ordinary clickable objects: a Stage click selects the drawing itself (selection never
  climbs into a frame layer), and the usual multi-selection move / scale / rotate / nudge / Inspector
  edits apply to all of them. Editor-only: previews and exports never see it.
- Commands: `view.editMultipleFrames` (toggle) and `edit.selectFramesInRange` (when on).

## Agents

`@savig/core` `transformFrames(project, layerId, { first, last, dx, dy, scale, rotation, originX,
originY })` moves every drawing of the layer exposed in the frame range and scales / rotates it
about the origin (default: the centre of those drawings' combined box at their keys' times). Each
drawing's pivot point moves like a point of the set and the drawing turns and scales about its own
pivot by the same amounts, which equals transforming the whole set (a render-parity test compares
it with transforming the layer itself). x/y keys shift with the base; rotation keys add the angle
and scale keys multiply. MCP `transform_frames`.

## Engine

`frameDrawingsInSpan(objects, start, end)`: every object under a frame-layer key whose exposure
window overlaps [start, end) seconds (each frame-controlled link in its chain must overlap).

No model change: no format bump.
