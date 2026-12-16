# Plan: Modify › Shape and the Ink Bottle for agents (roadmap 19, 7/17)

1. core `shape.ts`: `modifyShape(project, id, op)` over the engine's `shapeModifyBlocker` +
   `computeShapeModifyEffect` (throws with the reason when blocked, unchanged when nothing
   changes), wrappers `smoothShape`, `straightenShape`, `optimizeShape`, `expandFill`;
   `softenFillEdges` (returns band ids); `applyStroke` (Ink Bottle; editor locks ignored and
   kept).
2. MCP: `smooth_shape` (mode smooth | straighten, strength, recognizeShapes),
   `optimize_shape`, `expand_fill`, `soften_edges`, `apply_stroke`; all scene/symbol scoped.
3. No model change, so no DSL, describe or validate changes.
4. README tool list. Tests `core/src/shape.test.ts`, `mcp/src/shapeTools.test.ts`.
