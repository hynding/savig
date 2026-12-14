# Pencil tool: plan (roadmap 16, PR 7/12)

Spec: `specs/2026-12-14-pencil-tool-design.md`.

1. Engine `pencil.ts`: `pencilStroke` with ink (RDP), smooth (resample, corner split, relax,
   Schneider fit with handle guards) and straighten (RDP, oval / triangle / rectangle
   recognition, 45° line snap); `ellipsePathData`. Tests: noisy arcs stay within 5 px, corners
   stay corners, loops close, shapes are recognized, tolerance trades nodes for fidelity.
2. Editor state: `ToolMode` `pencil` (allowed in symbol edit), prefs `pencilMode` / `pencilWidth`
   / `pencilColor` with clamping setters, `addPencilStroke` (labelled "Draw pencil stroke",
   keeps the tool).
3. ui-core: `makePencilToolController`, `tool.pencil` (D), primitive options kind `pencil` with
   intents.
4. React: `usePencilTool` sharing the brush preview path, Stage press on background or object,
   toolbar icon and button (buttons narrowed to 24 px so 22 tools fit at 1280 px), Pencil options.
5. Agents: core `pencilPath`, MCP `pencil_path`.
6. E2E `e2e/pencil.spec.ts`: D selects the Pencil, a Straighten loop becomes a four-curve oval,
   an Ink stroke follows with the tool still active, undo removes it.
