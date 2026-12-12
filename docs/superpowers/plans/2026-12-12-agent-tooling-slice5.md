# Agent tooling — slice 5: savig CLI

Spec: `specs/2026-12-12-agent-tooling-design.md` (§Slice 5 design)

- [ ] `packages/cli`: `runCli` (node:util parseArgs), `main.ts`, `bin/savig.mjs`; root `pnpm savig`.
- [ ] Input loading for .savig, project .json and ShortDoc .json (schema-checked).
- [ ] Commands: describe, validate (--json), dsl, render, sheet, gif, export (7 formats).
- [ ] Tests: usage errors (exit 2), bad input (exit 1), each command and format.
- [ ] INDEX row, README, CLAUDE.md commands and layering.
