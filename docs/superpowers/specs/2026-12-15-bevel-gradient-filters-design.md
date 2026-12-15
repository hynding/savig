# Bevel, gradient glow and gradient bevel filters (roadmap 17, item 3)

## Goal

Add the three Animate filters Savig lacked, next to blur, drop shadow, glow and color adjustment,
so they render the same in every renderer and animate like the others.

## Model (format 13.4.0)

`FilterKind` gains `bevel`, `gradientGlow` and `gradientBevel`. `ObjectFilter` gains two optional
fields; absent fields keep parity:

- `shadowColor?: string` (bevel only; the highlight is the existing `color`, default `#ffffff`,
  shadow default `#000000`).
- `ramp?: GradientStop[]` (gradient kinds only, 2..32 stops sorted by offset; absent = the kind's
  default ramp).

Params (all keyframeable, clamped in `sampleFilters`):

| param | range | bevel | gradientGlow | gradientBevel |
|---|---|---|---|---|
| blur | 0..100 | 4 | 4 | 4 |
| strength | 0..10 | 1 | 1 | 1 |
| distance | -100..100 | 4 | 0 | 4 |
| angle | 0..360 deg | 45 | 45 | 45 |
| type | 0 inner, 1 outer, 2 full | 0 | 1 | 0 |
| knockout | 0..1 | 0 | 0 | 0 |

The format minor bumps to 13.4.0: older 13.x builds skip unknown kinds (`isFilterKind`) and the new
optional fields. `sanitizeFilters` keeps a string `shadowColor` on bevels and a clean ramp; a ramp
with fewer than 2 or more than 32 stops, or any stop outside 0..1, is dropped.

## Rendering

`engine/filters.ts` builds the primitives, so the Stage, preview, runtime, static and SMIL SVG and
Node raster renders all share them. The primitive structure depends only on the kind, never on
values: type and knockout are arithmetic coefficients and table values, so SMIL animates every
param in place.

- Bevel: blur the source alpha, offset it toward and away from the light, subtract both ways
  (`feComposite arithmetic`) for highlight and shadow masks, flood them with the two colors.
- Gradient glow: blurred, offset, strength-scaled alpha mapped through the ramp (alpha copied
  into RGBA by `feColorMatrix`, then `feComponentTransfer` tables, 17 samples).
- Gradient bevel: the difference of the two offsets around 0.5 mapped through the ramp.
- Type clips the effect with the source alpha (inner `effect*m`, outer `effect-effect*m`, full
  `effect`); knockout scales the source alpha before the effect is composed over it.

CSS SVG skips filters (as before) and Lottie warns, as for every filter.

## Editor

Inspector Add filter lists the three kinds; their cards show type as a select, knockout as a
checkbox, highlight + shadow colors for bevel and a ramp editor (color, position, opacity per stop,
add / remove, preview strip) for the gradient kinds. Palette: Add bevel / gradient glow / gradient
bevel. Store: `setFilterShadowColor`, `setFilterRamp` (clamped, sorted, capped at 32).

## Agents

Builders, DSL, validate ranges and MCP enums follow in roadmap 17 item 11 (filter agents).
