# Workspaces: preset and saved layouts (roadmap 20, PR 15/15)

Spec: `specs/2026-12-18-workspaces-design.md` (slice 2 section).

1. `editor-state/src/workspace.ts`: `WORKSPACE_PRESETS`, `SavedWorkspace`, save / delete / find /
   normalize helpers, `matchingWorkspace`; fix `normalizeWorkspace` keeping hidden side panels.
2. Store `savedWorkspaces` + preset / saved actions (transportPrefsSlice).
3. `useWorkspacePersistence` also loads and saves `savig-workspaces`.
4. ui-core `workspaceDialogViewModel(layout, saved)` gains the layout picker entries; Window
   commands `window.preset.<id>`.
5. Workspace dialog: Layout picker, Save workspace, delete buttons.
6. Tests: model + store, view model + commands, e2e preset/save/reload/delete in `workspace.spec.ts`.
