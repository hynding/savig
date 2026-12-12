# Agent tooling — slice 2: groups and symbols

Spec: `specs/2026-12-12-agent-tooling-design.md` (§Slice 2 design)

- [ ] `@savig/core` `groups.ts`: `groupObjects`, `ungroupObjects`, `createSymbol`, `placeInstance`,
      `withSymbol`; core depends on `@savig/interaction` for the editor's bounding boxes.
- [ ] MCP: `editingSymbolId` + `scoped()`; tools `group`, `ungroup`, `create_symbol`,
      `place_instance`, `edit_symbol`, `exit_symbol`; scene/document switches leave the symbol.
- [ ] DSL: `ShortGroup`, `ShortInstance`, `ShortDoc.symbols`; decompile groups, instances and
      symbols in dependency order; `load_dsl` description.
- [ ] Tests: builders, DSL round trip with identical renders, multi-scene library, MCP scoping and
      undo inside a symbol.
- [ ] INDEX row and README.
