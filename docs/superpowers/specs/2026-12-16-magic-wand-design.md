# Magic Wand (roadmap 18, item 2c)

## Goal
Animate's Magic Wand: pick the area of similar color in a picture. Polygon Lasso already ships
(roadmap 8, `lassoMode: 'polygon'`), so this slice adds only the wand, as the Lasso's third mode
(as in Animate, where the wand lives under the Lasso), so the toolbar keeps its width.

## Behavior
With Lasso → Wand, click a placed picture. The topmost visible picture under the pointer is
decoded (canvas, longest side ≤ 1024 px), flood-filled from the clicked pixel and traced
(engine `wandRegion`, reusing Trace Bitmap's loop tracer and curve fitting). The result is a new
drawing, "<picture> cutout", stacked just above the picture with the picture's transform, anchor,
animation, parent, mask and frame key, so it stays registered as the picture moves.
- Fill "Picture" (default): a bitmap fill of the same picture, so the cutout shows the same
  pixels and can be moved, recolored or masked on its own. Fill "Average color": the region's mean.
- Tolerance 0–100 (largest channel difference as a percent of 255, default 15); Contiguous
  (4-connected, default on; off takes every matching pixel). Transparent pixels match only
  transparent ones.
- One undo step; the cutout is selected. Locked pictures are refused with a toast.

## Code
engine `geom/trace.ts` `wandRegion`; `magicWand.ts` `pointToObjectLocal`, `wandPixelAt`,
`applyMagicWand`, `magicWandProject`; store `magicWandSlice`; React `useLassoTool` wand mode and
`decodeImageAsset`; Lasso options bar. Agents: painting agents slice (MCP `magic_wand`).
