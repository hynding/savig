# Asset Warp (roadmap 18, item 3a)

## Goal
Animate's Asset Warp: pin a drawing and drag the pins to bend it, with the pins keyable so the
bend animates. Savig already has Distort/Envelope (bake once) and bones + skinning (rigged); Asset
Warp sits between them: no bones, live, animatable.

## Model
`SceneObject.pinWarp?: { pins: WarpPin[] }`, `WarpPin { id, rest, at, xTrack?, yTrack? }` in the
drawing's local path coordinates (format 13.9.0, stamp-only minor: older 13.x builds draw the
drawing unbent). Up to 64 pins. `sanitizePinWarp` drops malformed pins/keys.

## Deformation
Rigid moving-least-squares (Schaefer, McPhail, Warren 2006) from the rest spots to the current
spots, weights 1/d². One pin translates; rigidly moved pins move everything rigidly; a point on a
pin lands exactly on it. Nodes map directly; handles map as f(anchor+h) − f(anchor). The first pin
turns a rect/ellipse into a path and densifies the outline (`densifyPath`, 12 px) so it bends
smoothly. A pin added to an already-bent drawing gets the rest spot the inverse map gives, so the
drawing doesn't jump.

## Rendering
`warpedPath(obj, path, time)` beside `skinnedPath` everywhere: runtime `computeFrame` (so the
Stage, preview, HTML, SMIL/CSS sampling and Node rasters), `renderDocument` frame 0 and Lottie
(sampled per frame, so the bend animates). The pivot comes from the unbent path, as with skins.
Skinned drawings, live booleans, compound shapes, polygons/stars and shape/size-animated drawings
are refused.

## Editor
Inspector Free transform row gains **Asset Warp** (also the palette command
`transform.assetWarp`): click the drawing's box to add a pin, drag a pin (dashed preview, commit on
release; keyed at the playhead when auto-key is on or the pin is already keyed), double-click a pin
to remove it, Esc to finish. Store `addWarpPinAt`, `moveWarpPinTo`, `removeWarpPin`.

## Agents
Agents slice: core builders + MCP `add_warp_pin`, `move_warp_pin`, `remove_warp_pin`; describe.
