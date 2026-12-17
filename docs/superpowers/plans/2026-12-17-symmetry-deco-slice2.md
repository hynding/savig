# Deco fills (roadmap 20, PR 10/15)

Spec: `specs/2026-12-17-symmetry-deco-design.md`.

1. Engine `deco.ts`: `decoRandom`, `decoGrid` (grid / brick, jitter, seed), `decoVine` (stems,
   leaves, flowers), `buildDecoFill` (shared symbol, instances, one group), `insidePairRings`; tests.
2. Store `decoFill(request)`: artboard or the selected object (a drawing keeps copies inside its
   outline), one commit, selects the group, toasts on errors or an empty fill.
3. Command `shape.decoFill` "Deco Fill…" + `CommandHost.openDecoFill`; React `DecoFillDialog`.
4. Agents: core `decoFill`; MCP `deco_fill`.
5. Tests: engine, store, core, MCP, e2e `deco-fill.spec.ts`.
