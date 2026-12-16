# Stroke scale modes and hairlines (roadmap 19, items 8-9)

Animate's stroke "Scale" option: how a stroke's thickness follows the object's scale.

## Model

`VectorStyle.strokeScale?: 'none' | 'horizontal' | 'vertical' | 'hairline'`. Absent = normal:
the stroke scales with the object (parity). FORMAT 13.12.0 (minor: older 13.x builds ignore the
field and scale the stroke normally); `sanitizeStrokeScale` drops unknown values.

- `none`: the stroke keeps its width however the object, its groups and its symbol instances
  are scaled.
- `horizontal` / `vertical`: the stroke follows only the horizontal / vertical scale.
- `hairline`: always 1 Stage pixel, whatever the width and scale (a width of 0 still draws).

Variable-width strokes (`widthProfile`) and live-boolean results ignore the mode.

## Rendering

No `vector-effect`: resvg (Node raster renders) ignores `non-scaling-stroke`, and it is
relative to the screen, so the editor's zoom would change it. Instead every renderer divides
the stroke-width attribute by the object's world scale. `scaledStrokeWidth(style, transform)`
(engine `strokeScale.ts`) parses the object's own transform chain (groups and symbol
instances, not the camera or the editor zoom) and returns
`width × keep / sqrt(|det|)`, where `keep` is 1 for none, the x-axis scale for horizontal
and the y-axis scale for vertical, and the width is 1 for hairline.

- `computeFrame` emits `FrameItem.strokeWidth` per frame; `applyFrameToNodes` writes it. This
  covers the preview, exported HTML, Node PNG / GIF / video renders.
- `renderDocument` writes the frame-0 width into the static markup; the editor Stage computes
  the same width for its React attribute.
- SMIL and CSS exports animate `stroke-width` when it changes; Lottie writes the width per
  sampled frame (its `w` channel).

## Agents (9/17)

Core `setStrokeScale`, DSL `strokeScale` on shapes, describe shows the mode, MCP
`set_stroke_scale`.

Gradient strokes were planned as item 9 but already exist (linear / radial stroke gradients,
animated, with Stage handles and Lottie export), so 9/17 is the agent side of stroke scale only.
