// Notes, tags and timeline markers (roadmap 15 slice 7). Every edit is one undo step; an edit
// that changes nothing makes no step. Markers belong to the active scene's timeline (or the
// single-scene project's) and are not edited inside a symbol.
import { newId, sceneMarkers, withNotes, withSceneMarkers, MARKER_LABEL_MAX, type Project, type TimeMarker } from '@savig/engine';
import type { SliceCreator, StoreGet } from '../store-internals';
import { selectActiveAssetId, selectActiveObjects, selectActiveSceneId } from '../selectors';

type NotesKeys = 'setObjectNotes' | 'setDocumentNotes' | 'setSceneNotes' | 'addMarker' | 'updateMarker' | 'removeMarker';

export type NotesPatch = { notes?: string | null; tags?: string[] | null };

function markerScope(get: StoreGet): { ok: boolean; sceneId: string | null } {
  const s = get();
  return { ok: selectActiveAssetId(s) == null, sceneId: selectActiveSceneId(s) };
}

function commitMarkers(get: StoreGet, markers: TimeMarker[]): void {
  const { sceneId } = markerScope(get);
  const project = get().history.present;
  const next = withSceneMarkers(project, sceneId, markers);
  if (JSON.stringify(sceneMarkers(next, sceneId)) === JSON.stringify(sceneMarkers(project, sceneId))) return;
  get().commit(next);
}

export const createNotesSlice: SliceCreator<NotesKeys> = (_set, get) => ({
  setObjectNotes(patch, ids) {
    const s = get();
    const objects = selectActiveObjects(s);
    const targetIds = new Set(ids ?? s.selectedObjectIds);
    let changed = false;
    const next = objects.map((o) => {
      if (!targetIds.has(o.id)) return o;
      const n = withNotes(o, patch);
      if (n !== o) changed = true;
      return n;
    });
    if (changed) get().commitActiveScene(next);
  },
  setDocumentNotes(patch) {
    const project = get().history.present;
    const next = withNotes(project, patch);
    if (next !== project) get().commit(next as Project);
  },
  setSceneNotes(sceneId, patch) {
    const project = get().history.present;
    const scene = project.scenes?.find((sc) => sc.id === sceneId);
    if (!scene) return;
    const next = withNotes(scene, patch);
    if (next === scene) return;
    get().commit({ ...project, scenes: project.scenes!.map((sc) => (sc === scene ? next : sc)) });
  },
  addMarker(time, label) {
    const { ok, sceneId } = markerScope(get);
    if (!ok) {
      get().pushToast('error', 'Markers belong to a scene timeline; leave the symbol first.');
      return null;
    }
    const markers = sceneMarkers(get().history.present, sceneId);
    const t = Math.max(0, time ?? get().time);
    const id = `marker-${newId()}`;
    const name = (label?.trim() || `Marker ${markers.length + 1}`).slice(0, MARKER_LABEL_MAX);
    commitMarkers(get, [...markers, { id, time: t, label: name }]);
    return id;
  },
  updateMarker(id, patch) {
    if (!markerScope(get).ok) return;
    const markers = sceneMarkers(get().history.present, markerScope(get).sceneId);
    const m = markers.find((x) => x.id === id);
    if (!m) return;
    const label = patch.label !== undefined ? patch.label.trim() : m.label;
    if (!label) return; // a marker keeps a name; remove it instead
    const time = patch.time !== undefined && Number.isFinite(patch.time) ? Math.max(0, patch.time) : m.time;
    commitMarkers(get, markers.map((x) => (x.id === id ? { ...x, label, time } : x)));
  },
  removeMarker(id) {
    if (!markerScope(get).ok) return;
    const markers = sceneMarkers(get().history.present, markerScope(get).sceneId);
    if (!markers.some((x) => x.id === id)) return;
    commitMarkers(get, markers.filter((x) => x.id !== id));
  },
});
