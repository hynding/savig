// Outline panel (roadmap 17 slice 6, spec 2026-12-15-outline-design): the engine's document tree,
// flattened to rows with depth, filtered by text and by kind, with the current selection marked.
// Collapse state is component-local (as in the Layers panel); a filter shows every match expanded.
import { selectActiveSceneId, type EditorState } from '@savig/editor-state';
import { OUTLINE_CATEGORIES, ROOT_SCENE_ID, buildOutline, outlineCategory, type OutlineCategory, type OutlineKind, type OutlineNode } from '@savig/engine';

export interface OutlineRowVM {
  key: string;
  depth: number;
  kind: OutlineKind;
  name: string;
  detail: string;
  hasChildren: boolean;
  /** The object is selected in the view being edited. */
  selected: boolean;
  hidden: boolean;
  locked: boolean;
  /** Matches the filter text (ancestors shown only for context are false). */
  match: boolean;
  /** Objects always; scenes only in a multi-scene document. */
  renamable: boolean;
  sceneId: string;
  path: string[];
  objectId?: string;
}

export interface OutlineVM {
  open: boolean;
  filter: string;
  categories: { id: OutlineCategory; label: string; shown: boolean }[];
  rows: OutlineRowVM[];
  count: number;
  truncated: boolean;
}

const LABEL: Record<OutlineCategory, string> = { shapes: 'Shapes', text: 'Text', symbols: 'Symbols', images: 'Images', groups: 'Groups' };

export function outlineViewModel(s: EditorState): OutlineVM {
  const o = s.outline;
  const categories = OUTLINE_CATEGORIES.map((id) => ({ id, label: LABEL[id], shown: !o.hidden.includes(id) }));
  if (!o.open) return { open: false, filter: o.filter, categories, rows: [], count: 0, truncated: false };
  const tree = buildOutline(s.history.present);
  const activeScene = selectActiveSceneId(s) ?? ROOT_SCENE_ID;
  const editPath = s.editPath;
  const selected = new Set(s.selectedObjectIds);
  const needle = o.filter.trim().toLowerCase();
  const hiddenKinds = new Set(o.hidden);
  const rows: OutlineRowVM[] = [];
  const multiScene = !!s.history.present.scenes;

  const shownKind = (n: OutlineNode) => {
    const c = outlineCategory(n.kind);
    return c === null || !hiddenKinds.has(c);
  };
  const matches = (n: OutlineNode) => needle === '' || n.name.toLowerCase().includes(needle) || n.detail.toLowerCase().includes(needle);
  // A node is listed when it is shown and matches, or any descendant is listed.
  const walk = (n: OutlineNode, depth: number): OutlineRowVM[] => {
    const kids = n.children.flatMap((c) => walk(c, depth + 1));
    const self = n.kind === 'scene' || (shownKind(n) && matches(n));
    if (!self && kids.length === 0) return [];
    const samePath = n.path.length === editPath.length && n.path.every((id, i) => id === editPath[i]);
    const row: OutlineRowVM = {
      key: n.key,
      depth,
      kind: n.kind,
      name: n.name,
      detail: n.detail,
      hasChildren: kids.length > 0,
      selected: n.objectId !== undefined && n.sceneId === activeScene && samePath && selected.has(n.objectId),
      hidden: !!n.hidden,
      locked: !!n.locked,
      match: needle !== '' && n.kind !== 'scene' && self,
      renamable: n.kind !== 'scene' || multiScene,
      sceneId: n.sceneId,
      path: n.path,
      ...(n.objectId !== undefined ? { objectId: n.objectId } : {}),
    };
    return [row, ...kids];
  };
  for (const scene of tree.scenes) rows.push(...walk(scene, 0));
  return { open: true, filter: o.filter, categories, rows, count: tree.count, truncated: tree.truncated };
}

export interface OutlineStore {
  getState: () => EditorState;
}

export function outlineIntents(store: OutlineStore) {
  const s = () => store.getState();
  return {
    toggleOpen: () => s().toggleOutlinePanel(),
    setFilter: (v: string) => s().setOutlineFilter(v),
    toggleCategory: (c: OutlineCategory) => s().toggleOutlineCategory(c),
    /** Go to the row's object (or scene). */
    go: (row: OutlineRowVM) => s().revealObject({ sceneId: row.sceneId, path: row.path, ...(row.objectId ? { objectId: row.objectId } : {}) }),
    rename: (row: OutlineRowVM, name: string) => {
      const n = name.trim();
      if (!n || n === row.name) return;
      if (row.kind === 'scene') {
        s().renameScene(row.sceneId, n);
        return;
      }
      if (!row.objectId) return;
      s().revealObject({ sceneId: row.sceneId, path: row.path, objectId: row.objectId });
      s().renameObject(row.objectId, n);
    },
  };
}
