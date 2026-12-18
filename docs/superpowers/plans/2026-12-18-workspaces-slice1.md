# Workspaces: show, hide, move and resize panels (roadmap 20, PR 14/15)

Spec: `specs/2026-12-18-workspaces-design.md`.

1. `editor-state/src/workspace.ts`: layout model, normalize, toggle / move / nudge / resize, view model.
2. Store `workspace` + actions (transportPrefsSlice).
3. App: panels rendered from the layout, `Splitter` edges, `useWorkspacePersistence`.
4. Window commands, ui-core `workspaceDialogViewModel`, `WorkspaceDialog`; desktop Window menu merge.
5. Tests: model, view model + commands, native menu, desktop menu, e2e `workspace.spec.ts`.
