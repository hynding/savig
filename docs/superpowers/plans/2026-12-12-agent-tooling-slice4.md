# Agent tooling — slice 4: JSON Schema and pointed validation

Spec: `specs/2026-12-12-agent-tooling-design.md` (§Slice 4 design)

- [ ] `packages/core/scripts/schemaGen.mjs` + `build-schema.mjs`, root `pnpm build:schema`;
      discriminator rewrite for tagged unions; committed `src/schema/*.schema.json`.
- [ ] `@savig/core` `schemaCheck.ts`: `checkShortDoc`, `checkProjectJson`, `formatSchemaIssues`.
- [ ] MCP: `load_dsl` refuses a doc that fails the schema; `open_file` lists schema problems.
- [ ] Validate: `duplicate-object-id`, `parent-cycle`; DSL `inFrameLayer` cycle guard.
- [ ] Tests: schema freshness, every template valid, message cases, MCP refusal, identity checks.
- [ ] INDEX row, README, CLAUDE.md (regenerate schemas after type changes).
