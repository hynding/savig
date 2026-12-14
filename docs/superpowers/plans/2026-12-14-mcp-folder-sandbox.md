# MCP folder sandbox: plan (roadmap 16, PR 12/12)

Spec: `specs/2026-12-14-mcp-folder-sandbox-design.md`.

1. `packages/mcp/src/sandbox.ts`: argument parsing (repeatable, `=` form, missing roots fail),
   real-path resolution for files that don't exist yet, containment that rejects `../` and
   sibling-prefix paths, and read/write checks with actionable messages.
2. `Session.sandbox`, set by `createSavigMcpServer` (from `process.argv` by default). The stdio
   entry logs the roots to stderr and exits 1 on a bad root.
3. Route every agent-named path through `checkRead` / `checkWrite`: data tables, open / save /
   migrate, Lottie, images, image sequences (folder and each file), WAV for lip sync and audio
   drivers, and `connect_editor`'s `bridgeFile`.
4. `.mcp.json` `--write-root .`; README section; tool description note.
5. Tests (`packages/mcp/src/sandbox.test.ts`): parsing, link escapes (file and folder, existing
   and to-be-created), every tool's refusal and success inside the roots, and the server default.
