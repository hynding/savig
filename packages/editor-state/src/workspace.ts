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

/** A well-formed layout from anything (stored JSON, a preset): unknown panels dropped, each side
 *  panel in exactly one column (hidden or not), a side panel missing everywhere put back in its default column, sizes
 *  clamped. */
export function normalizeWorkspace(raw: unknown): WorkspaceLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seen = new Set<PanelId>();
  const list = (v: unknown): SidePanelId[] =>
    (Array.isArray(v) ? v : []).filter((p): p is SidePanelId => SIDE.includes(p as SidePanelId) && !seen.has(p as PanelId) && !!seen.add(p as PanelId));
  const left = list(r.left);
  const right = list(r.right);
  // A hidden side panel keeps its column place, so `hidden` is deduped on its own.
  const hidden = [...new Set(Array.isArray(r.hidden) ? r.hidden : [])].filter((p): p is PanelId => (PANEL_IDS as readonly string[]).includes(p as string));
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

// ---- Slice 2: preset and saved layouts ------------------------------------------------------

export type WorkspacePresetId = 'essentials' | 'animator' | 'designer' | 'minimal';

export interface WorkspacePreset {
  id: WorkspacePresetId;
  name: string;
  description: string;
  layout: WorkspaceLayout;
}

/** Built-in layouts. Essentials is the default layout. */
export const WORKSPACE_PRESETS: readonly WorkspacePreset[] = [
  { id: 'essentials', name: 'Essentials', description: 'Every panel, the Inspector on the right', layout: DEFAULT_WORKSPACE },
  {
    id: 'animator',
    name: 'Animator',
    description: 'A tall Timeline with Layers and History beside the Stage',
    layout: { left: ['layers', 'library', 'history'], right: ['inspector', 'swatches', 'outline'], hidden: ['swatches', 'outline'], leftWidth: 220, rightWidth: 260, timelineHeight: 360 },
  },
  {
    id: 'designer',
    name: 'Designer',
    description: 'Library and Swatches on the left, Inspector and Layers on the right, a short Timeline',
    layout: { left: ['library', 'swatches', 'outline', 'history'], right: ['inspector', 'layers'], hidden: ['outline', 'history'], leftWidth: 220, rightWidth: 280, timelineHeight: 140 },
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'Only the Stage, the Inspector and the Timeline',
    layout: { left: ['library', 'swatches', 'layers', 'outline', 'history'], right: ['inspector'], hidden: ['library', 'swatches', 'layers', 'outline', 'history'], leftWidth: 220, rightWidth: 260, timelineHeight: 160 },
  },
];

export function workspacePreset(id: string): WorkspacePreset | undefined {
  return WORKSPACE_PRESETS.find((p) => p.id === id);
}

/** A layout the user saved under a name. */
export interface SavedWorkspace {
  name: string;
  layout: WorkspaceLayout;
}

export const MAX_SAVED_WORKSPACES = 30;
const NAME_MAX = 60;

const cleanName = (name: unknown): string => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');
const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const sameLayout = (a: WorkspaceLayout, b: WorkspaceLayout) => JSON.stringify(a) === JSON.stringify(b);

/** A well-formed saved list from anything (stored JSON): named entries only, names unique (case
 *  ignored, first wins), layouts normalized, at most MAX_SAVED_WORKSPACES. */
export function normalizeSavedWorkspaces(raw: unknown): SavedWorkspace[] {
  const out: SavedWorkspace[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const name = cleanName((item as { name?: unknown } | null)?.name);
    if (!name || out.some((w) => sameName(w.name, name))) continue;
    out.push({ name, layout: normalizeWorkspace((item as { layout?: unknown }).layout) });
    if (out.length >= MAX_SAVED_WORKSPACES) break;
  }
  return out;
}

/** Save `layout` under `name`, replacing an entry of the same name (case ignored) in place.
 *  A blank name changes nothing. */
export function saveNamedWorkspace(list: readonly SavedWorkspace[], name: string, layout: WorkspaceLayout): SavedWorkspace[] {
  const n = cleanName(name);
  if (!n) return [...list];
  const entry = { name: n, layout: normalizeWorkspace(layout) };
  const i = list.findIndex((w) => sameName(w.name, n));
  if (i >= 0) return list.map((w, j) => (j === i ? entry : w));
  return [...list, entry].slice(-MAX_SAVED_WORKSPACES);
}

export function deleteNamedWorkspace(list: readonly SavedWorkspace[], name: string): SavedWorkspace[] {
  return list.filter((w) => !sameName(w.name, name));
}

export function findNamedWorkspace(list: readonly SavedWorkspace[], name: string): SavedWorkspace | undefined {
  return list.find((w) => sameName(w.name, name));
}

/** The preset or saved layout the current layout equals, if any (presets first). */
export function matchingWorkspace(layout: WorkspaceLayout, saved: readonly SavedWorkspace[]): { kind: 'preset'; id: WorkspacePresetId; name: string } | { kind: 'saved'; name: string } | null {
  const preset = WORKSPACE_PRESETS.find((p) => sameLayout(normalizeWorkspace(p.layout), layout));
  if (preset) return { kind: 'preset', id: preset.id, name: preset.name };
  const own = saved.find((w) => sameLayout(w.layout, layout));
  return own ? { kind: 'saved', name: own.name } : null;
}
