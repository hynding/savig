// Find and Replace panel (roadmap 17 slice 5): framework-neutral view-model + intents over the
// editor store's `find` state and the engine search.
import { selectFindResults, type EditorState, type FindPanelQuery } from '@savig/editor-state';
import type { FindKind } from '@savig/engine';

/** At most this many hit rows render. */
export const FIND_MAX_ROWS = 200;

export interface FindHitRowVM {
  id: string;
  label: string;
  /** "3 matches", "swatch Brand red" … */
  detail: string;
  current: boolean;
  /** A swatch-linked color: listed, never replaced. */
  locked: boolean;
  /** Has an object to go to. */
  navigable: boolean;
}

export interface FindVM {
  open: boolean;
  focusRequest: number;
  query: FindPanelQuery;
  replacement: string;
  rows: FindHitRowVM[];
  /** Hits in all (rows may be capped). */
  hitCount: number;
  /** Matches in all (a text can hold several). */
  matchCount: number;
  /** 1-based position of the current hit, 0 = none. */
  position: number;
  error: string;
  /** Placeholder text for the Find field. */
  placeholder: string;
  canReplace: boolean;
  multiScene: boolean;
}

const PLACEHOLDER: Record<FindKind, string> = {
  text: 'Find text',
  font: 'Find font name',
  color: 'Find color, e.g. #ff0000',
  name: 'Find object, library or scene name',
};

export function findViewModel(s: EditorState): FindVM {
  const f = s.find;
  const { hits, error } = f.open ? selectFindResults(s) : { hits: [], error: '' };
  const at = hits.findIndex((h) => h.id === f.current);
  return {
    open: f.open,
    focusRequest: f.focusRequest,
    query: f.query,
    replacement: f.replacement,
    rows: hits.slice(0, FIND_MAX_ROWS).map((h) => ({
      id: h.id,
      label: h.label,
      detail: h.swatch !== undefined ? `swatch ${h.swatch}` : h.kind === 'color' ? h.value : `${h.matches} match${h.matches === 1 ? '' : 'es'}`,
      current: h.id === f.current,
      locked: h.swatch !== undefined,
      navigable: h.objectId !== undefined,
    })),
    hitCount: hits.length,
    matchCount: hits.reduce((n, h) => n + h.matches, 0),
    position: at + 1,
    error,
    placeholder: PLACEHOLDER[f.query.kind],
    canReplace: hits.some((h) => h.swatch === undefined),
    multiScene: !!s.history.present.scenes,
  };
}

export interface FindStore {
  getState: () => EditorState;
}

export function findIntents(store: FindStore) {
  const s = () => store.getState();
  return {
    close: () => s().closeFind(),
    setQuery: (patch: Partial<FindPanelQuery>) => s().setFindQuery(patch),
    setReplacement: (v: string) => s().setFindReplacement(v),
    next: () => s().findNext(1),
    previous: () => s().findNext(-1),
    /** Go to one listed hit. */
    goTo: (id: string) => s().goToFindHit(id),
    replace: () => s().replaceCurrent(),
    replaceAll: () => s().replaceAll(),
  };
}
