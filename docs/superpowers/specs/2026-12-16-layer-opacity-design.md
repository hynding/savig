# Layer opacity (roadmap 18, item 1)

A group (Savig's layer and folder) fades everything inside it. Compared with AniCraft ADR 0111
(layer opacity) and ADR 0141 (layer effects). Filters and blend modes on groups already existed
(specs 2026-11-13-filters, 2026-11-15-blend-modes); opacity was the missing layer effect: a group's
`base.opacity` and `tracks.opacity` were stored but never drawn.

Planned as "Break symbol apart to layers / Convert layers to symbol", which turned out to be
covered already: Break Apart (Mod+B) turns an instance into a group of independent copies keeping
its animation, and Create Symbol moves animated objects into a symbol in place.

## Rendering

`groupOpacityFactor(objects, obj, time)` (engine `groupTransform.ts`) is the product of the group
ancestors' sampled opacity (base, keys and modifiers; clamped to 0..1). `flattenInstances`
multiplies it into each leaf's `opacityFactor`, the same channel a symbol instance's opacity uses,
so the Stage, preview, HTML, SMIL and CSS SVG, Lottie and Node renders all draw it, animated or not.
Like instance opacity it multiplies each leaf (overlaps inside the group show through) rather than
compositing the group as one image.

Parity: under opaque groups the factor is exactly 1 and leaves are untouched. A file that stored a
translucent group (only possible through hand-made JSON; the editor had no control and the Lottie
importer pushes group opacity down to the leaves) now draws it translucent, as it said.

## Editor

The group panel in the Inspector gets an **opacity** field (keyed when auto-key is on, the base
value otherwise, like any group transform). VM `InspectorGroupVM.opacity`.

## Agents

In the roadmap 18 timeline agents PR: `describe` reports a translucent group's opacity.
