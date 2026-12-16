# Convert tween to frame-by-frame (roadmap 18, item 1)

Animate's **Convert to Frame-by-Frame Animation**: a tweened object becomes a frame-by-frame layer
of static drawings, one every frame (or every other frame, "on twos"). Compared with AniCraft ADR
0140 (`timeline.convert_to_frame_by_frame`).

## Model

Nothing new. The result is an ordinary frame layer (spec 2026-11-07): an `isGroup` container with
`frames`, whose direct children carry the `frameKeyId` of their key. No format change.

## Engine (`engine/src/frameByFrame.ts`)

- `tweenToFramesBlocker(obj, assets)`: why an object can't be converted, or null. Refused: groups,
  frame layers, bones, masks, skinned drawings, live booleans, text on a path, per-character text
  animation, repeaters, audio/data, and anything that doesn't change over time.
- Animation span: the first to the last key across every track the object has (transform, geometry,
  shape, colour, gradient, filter, dash, trim, motion path progress, time remap). A modifier
  (wiggle, loop) or a symbol instance whose own timeline plays animates the whole scene, so the span
  is the whole scene then.
- `freezeObjectAt(obj, asset, t, ids)`: a static copy of the object as `sampleObject` sees it at
  `t`. The base takes the sampled transform; tracks, shape/colour/gradient/dash/filter tracks,
  motion path, modifiers, drivers and time remaps are dropped; the trim and filter params are frozen
  to their values at `t`. A vector drawing whose path or paint changes gets its own asset copy with
  the sampled path (a primitive becomes a plain path), fill, stroke, gradients and dash offset; a
  transform-only tween keeps sharing its asset. A symbol instance keeps playing nothing: it gets a
  one-key `symbolTimeTrack` holding the inner frame it showed then.
- `convertTweenToFrames(objects, assets, id, { fps, every, duration })`: the frame layer takes the
  object's place in the list, its name, stacking, parent, frame key, mask, hidden, locked and guide
  flags. Keys sit at the span's frames, `every` apart, plus the span's last frame; the first key
  starts at 0 holding the opening pose; the layer ends at the scene duration so the last pose holds.
  More than 2,000 keys is refused.

So each drawing looks exactly as the tween did on its frame, and every renderer plays the layer
like any frame layer.

## Editor

- Store `convertTweenToFrames(every = 1)`: every selected convertible object, one undo step, the
  new layers selected; a toast says why when nothing converts.
- Commands **Convert tween to frame-by-frame** and **… on twos** (Animation), enabled when a
  selected object is animated and convertible.

## Agents

In the roadmap 18 timeline agents PR: a core builder and an MCP tool `convert_to_frames`.
