# Timeline agents (roadmap 18, 4/18)

Agent parity for item 1: convert to frames, saved eases and layer opacity.

1. Core `timelineAgents.ts`: `convertToFrames(project, objectId, { every })` (scene duration from
   the project; throws with the engine's reason), `resolveEasing(project, v)` (basic names, saved
   names, preset names ignoring case/spaces/dashes, or a validated cubic-bezier), `saveEase` (a
   curve or a preset name), `deleteEase` (id or name), `listEases`.
2. DSL: `ShortDoc.eases`; any key `easing` may be a saved or preset name (resolved before compile;
   driver and text-animator easings keep their four names); decompile writes `eases`.
3. Describe: `layer opacity=` on a translucent or keyed group; `Saved eases:` line.
4. MCP: `convert_to_frames`, `save_ease`, `delete_ease`, `list_eases`; tools taking `easing` as a
   free string (set_keyframe, skew/3D, trim, move/draw-on/camera) resolve preset and saved names.
5. Tests: core `timelineAgents.test.ts`, MCP `timelineTools.test.ts`; schema regenerated.
