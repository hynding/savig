// Workspaces (roadmap 20): the panel / layout dialog's rows. The layout model and its pure edits
// live in editor-state (workspace.ts); this shapes them for any UI.
import { DEFAULT_WORKSPACE, matchingWorkspace, PANEL_TITLES, WORKSPACE_PRESETS, type PanelId, type SavedWorkspace, type WorkspaceColumn, type WorkspaceLayout } from '@savig/editor-state';

export interface WorkspacePanelRowVM {
  id: PanelId;
  title: string;
  visible: boolean;
  /** Side column, or null for the Timeline (always the bottom row). */
  column: WorkspaceColumn | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

/** One entry of the layout picker: a preset (value `preset:<id>`) or a saved layout (`saved:<name>`). */
export interface WorkspaceLayoutOptionVM {
  value: string;
  label: string;
  kind: 'preset' | 'saved';
  description?: string;
}

export interface WorkspaceDialogVM {
  rows: WorkspacePanelRowVM[];
  isDefault: boolean;
  layouts: WorkspaceLayoutOptionVM[];
  /** The picker value the current layout equals, or '' (a custom, unsaved layout). */
  current: string;
  /** The saved layouts' names, for the delete buttons. */
  saved: string[];
}

/** Parse a layout picker value back into what to apply. */
export function parseWorkspaceLayoutValue(value: string): { kind: 'preset' | 'saved'; key: string } | null {
  const m = /^(preset|saved):(.+)$/.exec(value);
  return m ? { kind: m[1] as 'preset' | 'saved', key: m[2] } : null;
}

/** One row per panel, in column order (left top to bottom, then right, then the Timeline). */
export function workspaceDialogViewModel(layout: WorkspaceLayout, saved: readonly SavedWorkspace[] = []): WorkspaceDialogVM {
  const rows: WorkspacePanelRowVM[] = [];
  for (const column of ['left', 'right'] as const) {
    const list = layout[column];
    list.forEach((id, i) => rows.push({ id, title: PANEL_TITLES[id], visible: !layout.hidden.includes(id), column, canMoveUp: i > 0, canMoveDown: i < list.length - 1 }));
  }
  rows.push({ id: 'timeline', title: PANEL_TITLES.timeline, visible: !layout.hidden.includes('timeline'), column: null, canMoveUp: false, canMoveDown: false });
  const layouts: WorkspaceLayoutOptionVM[] = [
    ...WORKSPACE_PRESETS.map((p) => ({ value: `preset:${p.id}`, label: p.name, kind: 'preset' as const, description: p.description })),
    ...saved.map((w) => ({ value: `saved:${w.name}`, label: w.name, kind: 'saved' as const })),
  ];
  const match = matchingWorkspace(layout, saved);
  const current = !match ? '' : match.kind === 'preset' ? `preset:${match.id}` : `saved:${match.name}`;
  return { rows, isDefault: JSON.stringify(layout) === JSON.stringify(DEFAULT_WORKSPACE), layouts, current, saved: saved.map((w) => w.name) };
}
