# Workflow tools for agents (roadmap 17, 8/17)

Specs: `../specs/2026-12-15-find-replace-design.md`, `../specs/2026-12-15-outline-design.md`.

1. `@savig/core` `workflow.ts`: `findInDocument`, `replaceInDocument` (re-bakes wrapped text after
   text/font replacements), `documentOutline`, `documentOutlineText`. Tests `workflow.test.ts`.
2. MCP: `find`, `find_replace` (one undo step, `ids` to limit), `outline` (JSON tree), `describe`
   `outline: true`. Tests `mcp/src/workflowTools.test.ts`.
3. CLI `savig describe --outline`.
4. Saved commands and shortcuts are per-user editor preferences, so agents get no tool for them.
