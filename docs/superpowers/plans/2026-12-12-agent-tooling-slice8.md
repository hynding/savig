# Agent tooling — slice 8: live MCP bridge to the desktop app

Spec: `specs/2026-12-12-agent-tooling-design.md` (§Slice 8 design)

- [x] `services/src/platform/agentBridge.ts`: protocol types, info file, `createAgentBridgeHandler` (auth, origin/host checks, routes).
- [x] Desktop: `agentBridge.ts` (loopback HTTP server, 0600 info file, setting), `agentPage.ts` (IPC to the page), Help menu checkbox, preload `onAgentRequest`.
- [x] Store `applyExternalEdit`; page `agentBridgeHost.ts` (revisions, sanitize, named steps, undo/redo/history) wired in `desktopIntegration.ts`.
- [x] MCP: `editorLink.ts` (`connect_editor`, `disconnect_editor`, linked tool runs with conflict retry, editor undo/redo/history), server uses `dispatchTool`.
- [x] Tests: handler, desktop server, page host, MCP link against a fake editor; desktop e2e `desktop-agent-bridge.spec.ts`.
- [x] INDEX, README, CLAUDE.md.
