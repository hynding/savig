# Agent tooling — slice 1: files and editing existing objects

Spec: `specs/2026-12-12-agent-tooling-design.md`

- [ ] `@savig/core` `objects.ts`: `findObjects`, `renameObject`, `updateObject`, `setStyle`,
      `duplicateObjects`, `arrangeObject`, exported from `index.ts`, with tests.
- [ ] MCP `Session`: `filePath`, `binaries`, `history`, `future`; `runTool` records named undo
      steps and rolls back failed calls; `server.ts` uses it.
- [ ] MCP tools: `open_file`, `save_file`, `find_objects`, `update_object`, `set_style`,
      `duplicate_objects`, `delete_objects`, `arrange`, `undo`, `redo`, `history`.
- [ ] `new_short` / `load_dsl` / `load_template` drop the file binding.
- [ ] Tests: round trip with binaries, upgrade of an old file, bad files, scene targeting,
      shadowed keyframes, undo/redo labels, history limit, failed edits leave no history.
- [ ] README agent section and INDEX row.
