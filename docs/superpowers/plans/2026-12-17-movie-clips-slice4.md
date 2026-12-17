# Plan: interactive movie clips for agents (roadmap 20, 4/15)

Spec: `specs/2026-12-17-interactive-movie-clips-design.md` (slice 4).

1. Move the snippet catalog from ui-core to `engine/codeSnippets.ts`; ui-core imports it.
2. Core `snippets.ts`: `addCodeSnippet`, `codeSnippetList`, `symbolFrameLabels` + tests.
3. Describe: symbol frame labels, action kinds per behavior line.
4. MCP: `list_code_snippets`, `add_code_snippet`, `add_behavior` description and cheat-sheet.
5. README: interactivity line and the MCP tool list.
