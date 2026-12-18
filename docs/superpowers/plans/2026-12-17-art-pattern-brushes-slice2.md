# Art and pattern brushes for agents (roadmap 20, PR 12/15)

Spec: `specs/2026-12-17-art-pattern-brushes-design.md`.

1. Core `strokeBrush.ts`: `setStrokeBrush` over engine `applyStrokeBrush`, loud errors.
2. `describe` brush line; `validate` `stroke-brush-missing`.
3. DSL round-trip test (`style.strokeBrush` already passes through).
4. MCP `set_stroke_brush`.
5. Engine fix: a plain drawing used as a brush gets a pinned anchor.
6. Tests: core, MCP.
