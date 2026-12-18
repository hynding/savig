# Workspaces (roadmap 20, items 14–15)

Animate lets you arrange panels and save the arrangement as a workspace. Savig's layout was
fixed: Library, Swatches, Layers, Outline and History on the left, the Inspector on the right,
the Timeline below.

## Model (slice 1)

`WorkspaceLayout` in `editor-state/src/workspace.ts`: `left` / `right` (side panels top to
bottom), `hidden` (any panel, the Timeline included), `leftWidth`, `rightWidth`,
`timelineHeight`. `DEFAULT_WORKSPACE` is the old fixed layout, and the app adds no inline grid
styles for it (parity). `normalizeWorkspace` makes anything well-formed: each panel in one place,
a missing panel back in its default column, sizes clamped (left 140–600, right 180–640, Timeline
120–700).

The store's `workspace` is a per-user view preference, like the theme: it survives newProject, is
not part of the document or its undo history, and the app keeps it in browser storage
(`savig-workspace`, followed across tabs). Actions: `setWorkspace`, `togglePanel`, `movePanel`,
`nudgePanel`, `resizeWorkspace`, `resetWorkspace`.

## Editor (slice 1)

- **Window** commands: "Show or hide <panel>" for each panel, "Workspace…", "Reset workspace".
  On the desktop they fill the system Window menu (above Minimize / Zoom).
- **Workspace dialog**: per panel a Show checkbox, a Left / Right column select and up / down
  buttons; Reset workspace.
- **Splitters** on the Stage's left, right and bottom edges resize the columns and the Timeline
  (drag, arrow keys ±10 px or ±50 px with Shift, double-click to reset).
- A column with no visible panel collapses to zero width. The left column keeps the "Assets"
  label while it holds the Library, the right one "Inspector" while it holds the Inspector.

## Saved and preset layouts (slice 2)

See the slice-2 plan.

## Agents

Workspaces are editor chrome, not document content, so there is no builder or MCP tool.
