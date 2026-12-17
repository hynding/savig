# Layer parenting, slice 2 (roadmap 20, PR 8/15): agents

Spec: `specs/2026-12-17-layer-parenting-design.md`.

1. Core `layerParent.ts`: `setParentLayer(project, id, parent | null, { keepPlace, time })` over the
   engine's `setFollow` (keep place) or a raw link (`keepPlace: false`); `parentLayers`. Fails loud
   on unknown ids, grouped objects, itself and loops.
2. Describe: `follows=<id>` on a top-level follower.
3. Validate: `follow-missing` (error), `follow-grouped` (warn), `follow-loop` (error), per objects
   list (root, scenes, symbols).
4. DSL: `follows` on every object and frame layer, compiled as-is and decompiled from `followId`.
   Rebuild the ShortDoc schema.
5. MCP `set_parent_layer` (`id`, `parent` or null, `keepPlace`, `time`), scoped to the current
   scene or symbol. README tool list.
6. Tests: core builder, describe / validate / DSL round trip, MCP tool.
