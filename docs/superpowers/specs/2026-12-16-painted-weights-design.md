# Painted bone weights (roadmap 18, item 3b)

## Goal
Bone skinning (roadmap 2) computes each node's bone weights automatically. Animate-style rigs need
hand control: brush how strongly each bone pulls each part of the drawing.

## Model
No change: `SkinSpec.weights` (one row per node, one weight per bone, rows sum to 1) already holds
the weights every renderer uses. Painting edits those numbers. Rebind recomputes automatic weights
(as before), so it replaces painted ones.

## Brush
engine `skinWeights.ts`: `paintWeightsDab(weights, nodes, bone, center, radius, strength, mode)`
changes the bone's weight on nodes under the brush with a smooth (1−t²)² falloff; **add** moves it
toward 1, **remove** toward 0, **smooth** toward the mean of the node's path neighbours. Each changed
row is rebalanced by `setBoneWeight` (other bones scaled to share the rest, or evenly when they held
nothing). `skinWeightsProblem` validates a full replacement (row count, row length, ≥ 0, sum 1).

## Editor
Inspector skin row: **Paint weights** opens the brush (bone, Add/Remove/Smooth, size in the
drawing's px, strength 0–1); Esc closes it. The Stage overlay shows every node as a dot coloured by
the chosen bone's weight (blue 0 → red 1) at the current pose, a ring at the pointer, and a dashed
preview of the bend while painting. A stroke paints into a working copy and commits once
(`setSkinWeights`, one undo step).

## Agents
Agents slice: core `paintSkinWeights` / `setSkinWeights`, MCP `paint_weights`, `set_skin_weights`,
and describe shows the dominant bone per node range.
