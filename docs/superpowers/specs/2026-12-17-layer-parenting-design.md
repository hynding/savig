# Layer parenting (roadmap 20, items 7–8)

## Goal

Let one object follow another's whole transform without being grouped with it, the way Animate's
layer parenting and After Effects' parent pick-whip work: a hand follows a forearm, the forearm
follows an upper arm, and each keeps its own keys, opacity, z-order and Layers row.

## Model

`SceneObject.followId?: string` names another object in the same objects list (the root scene,
a scene, or a symbol's own objects). Absent = follows nothing; files without it render and export
byte-identically (parity). Format **13.18.0** (stamp-only migration; `sanitizeFollow` drops a
non-string, self, or missing target on load).

Rules:

- Honoured only when the object has no `parentId`. A grouped object composes through its group;
  a group itself may follow, carrying its members.
- The target may be anything in the list: a drawing, a symbol instance, a group, a grouped
  object, or another follower (chains).
- Only the transform is inherited. Opacity, visibility, lock, masks, filters and z-order are not.
- Loops are refused when linking and cut by every chain walker's `seen` guard if a file has one.

## Rendering

`transformParentOf(objects, obj)` returns the group container, else the follow target. Every
transform-chain walker uses it: `groupTransformPrefix` (the prefix `flattenInstances` puts on each
leaf, so the Stage, preview, exported HTML, SMIL SVG, CSS SVG, Lottie, PNG / GIF / video renders
all follow), `worldChain` (text on path, blends), boolean geometry, the magic wand, snapping
vertices and the Shape Builder's world-to-local map. A followed drawing with a fractional anchor
resolves its pivot against its box exactly as `computeFrame` does (`chainLink`), which needs its
asset; callers pass the asset map. `groupOpacityFactor`, `isRenderHidden` and `isLockedInTree`
keep walking groups only. The static `<use>` optimisation skips followers.

## Editing

- Inspector **Parent** section: a "Follows" select (None plus every object that wouldn't loop),
  disabled with a hint for grouped objects, and a "Followed by …" line. Layers rows show a
  `⤷ Parent` badge.
- `setObjectFollow(childId, targetId | null)` links or unlinks without a visible jump at the
  playhead: the child's base and x / y / scale / rotation keys are re-expressed from the old chain
  into the new one, both sampled at the playhead. When only one of x / y is keyed the other gains
  matching keys, because a turned parent mixes them. Exact for move, rotate and uniform scale;
  a parent's skew or 3D tilt is not carried (as with grouping). One undo step ("Set parent" /
  "Clear parent").
- Dragging or nudging a follower turns the stage move into its parent's space, so it tracks the
  pointer under a rotated or scaled parent. Moving a parent together with its follower moves the
  follower once. Drag previews of followers, and of objects others follow, recompute the frame so
  the whole chain moves live. Selection, resize, scale, rotate, gradient, width, warp and node
  handles draw inside the follower's parent transform.
- Deleting an object unlinks its followers in place. Grouping a follower, or dissolving a group
  that follows something, unlinks first. Making a symbol unlinks links that would cross between
  the symbol's members and what stays outside. Duplicating or pasting a parent with its follower
  relinks the copy to the copy.

## Agents (slice 8)

Core builder `setParentLayer(project, id, parent | null, { keepPlace = true, time = 0 })` and
`parentLayers`; describe (`follows=<id>`); validate (`follow-missing`, `follow-grouped`,
`follow-loop`); DSL field `follows` (written as-is: the object's own values are in the parent's
space); MCP tool `set_parent_layer` (`keepPlace: false` writes the link as-is).

## Out of scope

A timeline pick-whip; inheriting opacity; parenting across scenes or into a symbol.
