# Modify › Shape and the Ink Bottle (roadmap 19, items 5-7)

Animate's Modify › Shape commands and Ink Bottle tool, for Savig's vector paths.

## Commands (5/17)

All four act on every selected, unlocked vector path (shapeType `path`) as one undo step. They
work on the path and on its compound rings. Rectangles, ellipses and text are skipped (convert
them to paths first).

- **Smooth**: rounds corners and evens out wobbles. The rendered curve is resampled (about 40
  samples across the shape's diagonal), relaxed with Laplacian smoothing (each point halfway to
  its neighbours' midpoint, 30 passes), scaled back to its old area when closed so a fill doesn't
  shrink, then re-fitted to Béziers (Schneider fit, no corner splits). Running it again smooths
  more.
- **Straighten**: the Pencil's Straighten mode run on the existing path: straight runs, and loops
  that are close to an oval, triangle or rectangle snap to that shape. Tolerance is 2% of the
  shape's diagonal.
- **Optimize Curves…** (Mod+Alt+Shift+C): a dialog with a strength of 0-100 (default 50). The path
  is re-fitted with tolerance `diag × (0.001 + 0.02 × strength/100)`, splitting at sharp corners.
  A re-fit that would need more nodes keeps the original.
- **Expand Fill…**: a dialog with a distance in Stage pixels (default 4) and Expand / Inset.
  The fill's region (rings filled even-odd) is unioned with, or has subtracted, the band within
  the distance of its edges (the union of a rectangle along each edge and a disc at each vertex,
  so a large inset that meets itself behaves). Distances are divided by the object's scale so
  they are Stage pixels. Results can split or gain holes (compound rings). An inset that removes
  the whole shape changes nothing and says so. Needs a closed path.

Blocked with a toast (nothing changes): locked objects, morphing paths (shape keyframes),
live-boolean results and operands, skinned and pin-warped paths, whose per-node data would not
survive a re-fit. The rotate/scale pivot is pinned to where it was (anchor made absolute), and a
stamped polygon/star loses its primitive parameters, as with node editing.

No model change: the output is ordinary path data, so every renderer already draws it.

## Soften Fill Edges and Ink Bottle (6/17)

- **Soften Fill Edges…**: distance, number of steps and Expand / Inset. Adds
  `steps` band objects just above the shape (each the ring between two nested expansions or insets, `distance/steps` apart), filled
  with the shape's colour at falling opacity, like Animate's banded soft edge.
- **Ink Bottle** tool (F; S is the Star tool): click a shape or text to give it the current stroke colour and width (adds a
  stroke where it had none, changes it where it had one).

## Agents (7/17)

`@savig/core` builders `smoothShape`, `straightenShape`, `optimizeShape`, `expandFill`,
`softenFillEdges`, `applyStroke`; MCP tools `smooth_shape`, `optimize_shape`, `expand_fill`,
`soften_edges`, `apply_stroke`.
