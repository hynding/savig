// Find and Replace (roadmap 17 slice 5, spec 2026-12-15-find-replace-design). The search itself is
// engine `findInProject` / `replaceInProject`, shared with agents; this slice keeps the panel's
// query and walks the editor to a hit (scene, symbols to enter, object to select).
import { ROOT_SCENE_ID, findInProject, findQueryError, replaceInProject, type FindHit, type FindQuery, type Project } from '@savig/engine';
import { selectActiveSceneId } from '../selectors';
import type { EditorState, FindPanelQuery, SliceCreator } from '../store-internals';

type FindKeys = 'openFind' | 'closeFind' | 'setFindQuery' | 'setFindReplacement' | 'findNext' | 'goToFindHit' | 'replaceCurrent' | 'replaceAll';

/** The engine query for the panel's settings (scope 'scene' = the scene being edited). */
export function engineFindQuery(s: EditorState): FindQuery {
  const q: FindPanelQuery = s.find.query;
  const out: FindQuery = { kind: q.kind, find: q.find, matchCase: q.matchCase, wholeWord: q.wholeWord, regex: q.regex };
  if (q.kind === 'color') out.tolerance = q.tolerance;
  if (q.scope === 'scene') out.sceneId = selectActiveSceneId(s) ?? ROOT_SCENE_ID;
  return out;
}

/** The panel's hits, or the reason there are none to search for. */
export function selectFindResults(s: EditorState): { hits: FindHit[]; error: string } {
  const q = engineFindQuery(s);
  if (q.find === '') return { hits: [], error: '' };
  const error = findQueryError(q);
  if (error) return { hits: [], error };
  return { hits: findInProject(s.history.present, q), error: '' };
}

/** Bring the editor to a hit: its scene, its symbol path, its object selected. */
function goTo(project: Project, get: () => EditorState, hit: FindHit): void {
  const s = get();
  if (hit.sceneId && project.scenes && hit.sceneId !== selectActiveSceneId(s)) s.selectScene(hit.sceneId);
  if (!hit.objectId) return;
  const path = hit.path ?? [];
  const now = get().editPath;
  const same = now.length === path.length && now.every((id, i) => id === path[i]);
  if (!same) {
    get().exitToDepth(0);
    for (const id of path) get().enterSymbol(id);
  }
  get().selectObject(hit.objectId);
}

export const createFindSlice: SliceCreator<FindKeys> = (set, get) => ({
  openFind(kind) {
    const f = get().find;
    set({ find: { ...f, open: true, focusRequest: f.focusRequest + 1, query: kind ? { ...f.query, kind } : f.query } });
  },
  closeFind() {
    if (get().find.open) set({ find: { ...get().find, open: false } });
  },
  setFindQuery(patch) {
    const f = get().find;
    set({ find: { ...f, query: { ...f.query, ...patch }, current: null } });
  },
  setFindReplacement(replacement) {
    set({ find: { ...get().find, replacement } });
  },
  findNext(direction = 1) {
    const { hits, error } = selectFindResults(get());
    if (error || hits.length === 0) {
      if (get().find.query.find !== '') get().pushToast('info', error || 'No matches.');
      return;
    }
    const at = hits.findIndex((h) => h.id === get().find.current);
    const next = hits[at < 0 ? (direction > 0 ? 0 : hits.length - 1) : (at + direction + hits.length) % hits.length];
    set({ find: { ...get().find, current: next.id } });
    goTo(get().history.present, get, next);
  },
  goToFindHit(id) {
    const hit = selectFindResults(get()).hits.find((h) => h.id === id);
    if (!hit) return;
    set({ find: { ...get().find, current: hit.id } });
    goTo(get().history.present, get, hit);
  },
  replaceCurrent() {
    const s = get();
    const { hits, error } = selectFindResults(s);
    if (error || hits.length === 0) return;
    const cur = hits.find((h) => h.id === s.find.current);
    if (!cur) {
      // Nothing visited yet: go to the first hit so the user sees what will change.
      get().findNext(1);
      return;
    }
    if (cur.swatch !== undefined) {
      get().pushToast('info', `That color comes from the global swatch "${cur.swatch}". Edit the swatch to recolor it.`);
      get().findNext(1);
      return;
    }
    const r = replaceInProject(s.history.present, engineFindQuery(s), s.find.replacement, [cur.id]);
    if (r.replaced > 0) get().commit(r.project);
    get().findNext(1);
  },
  replaceAll() {
    const s = get();
    const q = engineFindQuery(s);
    if (q.find === '' || findQueryError(q)) return 0;
    const r = replaceInProject(s.history.present, q, s.find.replacement);
    if (r.replaced > 0) get().commit(r.project);
    set({ find: { ...get().find, current: null } });
    const skipped = r.skipped.length ? ` ${r.skipped.length} swatch-linked color${r.skipped.length === 1 ? '' : 's'} left alone.` : '';
    get().pushToast('info', `${r.replaced === 0 ? 'Nothing replaced.' : `Replaced ${r.replaced} ${r.replaced === 1 ? 'place' : 'places'}.`}${skipped}`);
    return r.replaced;
  },
});
