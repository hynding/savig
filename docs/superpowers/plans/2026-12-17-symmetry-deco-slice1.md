# Symmetry brush (roadmap 20, PR 9/15)

Spec: `specs/2026-12-17-symmetry-deco-design.md`.

1. Engine `symmetry.ts`: modes, `symmetryCopyCount`, `symmetryMaps`, `symmetryStrokes`, `symmetryGuideLines`; tests.
2. Store: `brushSymmetry` state + `setBrushSymmetry` (clamps copies 2..24, wraps the angle, null
   centre = artboard centre); `addBrushStrokes` (one commit, grouped "Symmetry", loose in a frame key).
3. Brush controller: preview draws every copy; commit builds each copy's shape like a single stroke.
4. UI: Brush options (Symmetry, Copies, Angle, Centre artboard), Stage guide overlay, Alt+click centre.
5. Agents: core `brushSymmetric`; MCP `brush_path` `symmetry`.
6. Tests: engine, controller/store, core, MCP, e2e `symmetry-brush.spec.ts`.
