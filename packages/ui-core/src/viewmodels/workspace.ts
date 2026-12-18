// Workspaces (roadmap 20): the panel / layout dialog's rows. The layout model and its pure edits
// live in editor-state (workspace.ts); this shapes them for any UI.
import { DEFAULT_WORKSPACE, PANEL_TITLES, type PanelId, type WorkspaceColumn, type WorkspaceLayout } from '@savig/editor-state';

export interface WorkspacePanelRowVM {
  id: PanelId;
  title: string;
  visible: boolean;
  /** Side column, or null for the Timeline (always the bottom row). */
  column: WorkspaceColumn | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export interface WorkspaceDialogVM {
  rows: WorkspacePanelRowVM[];
  isDefault: boolean;
}

/** One row per panel, in column order (left top to bottom, then right, then the Timeline). */
export function workspaceDialogViewModel(layout: WorkspaceLayout): WorkspaceDialogVM {
  const rows: WorkspacePanelRowVM[] = [];
  for (const column of ['left', 'right'] as const) {
    const list = layout[column];
    list.forEach((id, i) => rows.push({ id, title: PANEL_TITLES[id], visible: !layout.hidden.includes(id), column, canMoveUp: i > 0, canMoveDown: i < list.length - 1 }));
  }
  rows.push({ id: 'timeline', title: PANEL_TITLES.timeline, visible: !layout.hidden.includes('timeline'), column: null, canMoveUp: false, canMoveDown: false });
  return { rows, isDefault: JSON.stringify(layout) === JSON.stringify(DEFAULT_WORKSPACE) };
}
