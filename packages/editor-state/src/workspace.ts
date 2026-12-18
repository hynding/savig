// Workspaces (roadmap 20, spec 2026-12-18-workspaces-design): which panels show, in which side
// column and order, and how big the columns and Timeline are. A per-user view preference kept
// outside the project (like the theme); framework-neutral so the Svelte app can reuse it.

/** Every dockable panel. The Stage is always shown. */
export const PANEL_IDS = ['library', 'swatches', 'layers', 'outline', 'history', 'inspector', 'timeline'] as const;
export type PanelId = (typeof PANEL_IDS)[number];
/** Panels that live in a side column (the Timeline is the bottom row). */
export type SidePanelId = Exclude<PanelId, 'timeline'>;
export type WorkspaceColumn = 'left' | 'right';

export const PANEL_TITLES: Record<PanelId, string> = {
  library: 'Library',
  swatches: 'Swatches',
  layers: 'Layers',
  outline: 'Outline',
  history: 'History',
  inspector: 'Inspector',
  timeline: 'Timeline',
};

export interface WorkspaceLayout {
  /** Side panels top to bottom in each column. A panel is in at most one list. */
  left: SidePanelId[];
  right: SidePanelId[];
  /** Panels that are hidden (side panels in no column, or 'timeline'). */
  hidden: PanelId[];
  /** Column widths and Timeline height in px. */
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
}

export const WORKSPACE_LIMITS = {
  leftWidth: [140, 600],
  rightWidth: [180, 640],
  timelineHeight: [120, 700],
} as const;

/** The layout Savig always had: everything on the left except the Inspector. */
export const DEFAULT_WORKSPACE: WorkspaceLayout = {
  left: ['library', 'swatches', 'layers', 'outline', 'history'],
  right: ['inspector'],
  hidden: [],
  leftWidth: 220,
  rightWidth: 260,
  timelineHeight: 220,
};

const SIDE: readonly SidePanelId[] = PANEL_IDS.filter((p): p is SidePanelId => p !== 'timeline');
const clamp = (v: unknown, [lo, hi]: readonly [number, number], dflt: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : dflt;

/** A well-formed layout from anything (stored JSON, a preset): unknown panels dropped, each panel
 *  in exactly one place, a side panel missing everywhere put back in its default column, sizes
 *  clamped. */
export function normalizeWorkspace(raw: unknown): WorkspaceLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seen = new Set<PanelId>();
  const list = (v: unknown): SidePanelId[] =>
    (Array.isArray(v) ? v : []).filter((p): p is SidePanelId => SIDE.includes(p as SidePanelId) && !seen.has(p as PanelId) && !!seen.add(p as PanelId));
  const left = list(r.left);
  const right = list(r.right);
  const hidden = (Array.isArray(r.hidden) ? r.hidden : []).filter((p): p is PanelId => (PANEL_IDS as readonly string[]).includes(p as string) && !seen.has(p as PanelId) && !!seen.add(p as PanelId));
  for (const p of SIDE) {
    if (seen.has(p)) continue;
    if (DEFAULT_WORKSPACE.right.includes(p)) right.push(p);
    else left.push(p);
  }
  return {
    left,
    right,
    hidden,
    leftWidth: clamp(r.leftWidth, WORKSPACE_LIMITS.leftWidth, DEFAULT_WORKSPACE.leftWidth),
    rightWidth: clamp(r.rightWidth, WORKSPACE_LIMITS.rightWidth, DEFAULT_WORKSPACE.rightWidth),
    timelineHeight: clamp(r.timelineHeight, WORKSPACE_LIMITS.timelineHeight, DEFAULT_WORKSPACE.timelineHeight),
  };
}

export function isPanelVisible(layout: WorkspaceLayout, id: PanelId): boolean {
  return !layout.hidden.includes(id);
}

/** Show or hide a panel; a hidden side panel keeps its place in its column. */
export function togglePanel(layout: WorkspaceLayout, id: PanelId, visible = !isPanelVisible(layout, id)): WorkspaceLayout {
  const hidden = layout.hidden.filter((p) => p !== id);
  return { ...layout, hidden: visible ? hidden : [...hidden, id] };
}

/** Move side panel `id` to `column` at `index` (clamped; absent = the end), and show it. */
export function movePanel(layout: WorkspaceLayout, id: SidePanelId, column: WorkspaceColumn, index?: number): WorkspaceLayout {
  const left = layout.left.filter((p) => p !== id);
  const right = layout.right.filter((p) => p !== id);
  const target = column === 'left' ? left : right;
  const at = index === undefined ? target.length : Math.max(0, Math.min(target.length, Math.round(index)));
  target.splice(at, 0, id);
  return { ...layout, left, right, hidden: layout.hidden.filter((p) => p !== id) };
}

/** Move side panel `id` one place up (-1) or down (+1) within its column. */
export function nudgePanel(layout: WorkspaceLayout, id: SidePanelId, by: -1 | 1): WorkspaceLayout {
  const column: WorkspaceColumn = layout.left.includes(id) ? 'left' : 'right';
  const list = layout[column];
  const i = list.indexOf(id);
  if (i < 0 || i + by < 0 || i + by >= list.length) return layout;
  return movePanel(layout, id, column, i + by);
}

/** Change a column width or the Timeline height (clamped). */
export function resizeWorkspace(layout: WorkspaceLayout, key: 'leftWidth' | 'rightWidth' | 'timelineHeight', px: number): WorkspaceLayout {
  return { ...layout, [key]: clamp(px, WORKSPACE_LIMITS[key], layout[key]) };
}

/** What the app renders: the visible panels of each column, whether each region shows, and the
 *  grid track sizes. A column with nothing visible collapses to 0. */
export interface WorkspaceViewModel {
  left: SidePanelId[];
  right: SidePanelId[];
  timeline: boolean;
  columns: string;
  /** The bottom row's size; null = the stylesheet's (the default layout keeps it, parity). */
  timelineRow: string | null;
  isDefault: boolean;
}

export function workspaceViewModel(layout: WorkspaceLayout): WorkspaceViewModel {
  const show = (p: PanelId) => !layout.hidden.includes(p);
  const left = layout.left.filter(show);
  const right = layout.right.filter(show);
  const timeline = show('timeline');
  return {
    left,
    right,
    timeline,
    columns: `${left.length ? layout.leftWidth : 0}px 1fr ${right.length ? layout.rightWidth : 0}px`,
    timelineRow: !timeline ? '0px' : layout.timelineHeight !== DEFAULT_WORKSPACE.timelineHeight ? `${layout.timelineHeight}px` : null,
    isDefault: JSON.stringify(layout) === JSON.stringify(DEFAULT_WORKSPACE),
  };
}
