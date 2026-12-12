/** Notes, tags and timeline markers (roadmap 15 slice 7, spec 2026-12-12-agent-tooling): authoring
 *  metadata on objects, scenes and the document, for people and agents. Never drawn; exports leave
 *  it out. A patch field left out is kept; null, '' or [] clears it. Pure; unknown ids throw. */
import { newId, sceneMarkers, withNotes, withSceneMarkers, MARKER_LABEL_MAX } from '@savig/engine';
import type { Project, Scene, TimeMarker } from '@savig/engine';

export interface NotesPatch {
  notes?: string | null;
  tags?: string[] | null;
}

/** Notes / tags on an object of the project view (root, or a scene via withScene). */
export function setObjectNotes(project: Project, objectId: string, patch: NotesPatch): Project {
  if (!project.objects.some((o) => o.id === objectId)) throw new Error(`No object "${objectId}". Use find_objects or describe to see the ids.`);
  return { ...project, objects: project.objects.map((o) => (o.id === objectId ? withNotes(o, patch) : o)) };
}

/** Notes / tags on the document as a whole. */
export function setDocumentNotes(project: Project, patch: NotesPatch): Project {
  return withNotes(project, patch);
}

function findScene(project: Project, scene: string | number): Scene {
  if (!project.scenes) throw new Error('This project has one scene; use the document notes, or markers without a scene.');
  const found = typeof scene === 'number' ? project.scenes[scene] : project.scenes.find((s) => s.id === scene || s.name === scene);
  if (!found) {
    const list = project.scenes.map((s, i) => `${i}: ${s.id} "${s.name}"`).join(', ');
    throw new Error(`No scene ${typeof scene === 'number' ? `at index ${scene}` : `"${scene}"`} (scenes: ${list})`);
  }
  return found;
}

/** Notes / tags on one scene (id, name or 0-based index) of a multi-scene project. */
export function setSceneNotes(project: Project, scene: string | number, patch: NotesPatch): Project {
  const target = findScene(project, scene);
  const next = withNotes(target, patch);
  return next === target ? project : { ...project, scenes: project.scenes!.map((s) => (s === target ? next : s)) };
}

function sceneIdOf(project: Project, scene: string | number | undefined): string | null {
  if (scene === undefined) {
    if (project.scenes && project.scenes.length > 1) throw new Error('This project has several scenes; say which one (scene id, name or index).');
    return project.scenes?.[0]?.id ?? null;
  }
  return findScene(project, scene).id;
}

/** The markers of a scene (or of a single-scene project), sorted by time. */
export function listMarkers(project: Project, scene?: string | number): TimeMarker[] {
  return sceneMarkers(project, sceneIdOf(project, scene));
}

/** Add a named marker at `time` (seconds on that scene's clock). Returns its id. */
export function addMarker(project: Project, spec: { time: number; label: string; id?: string; scene?: string | number }): { project: Project; id: string } {
  if (typeof spec.time !== 'number' || !Number.isFinite(spec.time) || spec.time < 0) throw new Error('A marker needs a time of 0 seconds or more.');
  const label = typeof spec.label === 'string' ? spec.label.trim() : '';
  if (!label) throw new Error('A marker needs a label.');
  if (label.length > MARKER_LABEL_MAX) throw new Error(`A marker label can be at most ${MARKER_LABEL_MAX} characters.`);
  const sceneId = sceneIdOf(project, spec.scene);
  const markers = sceneMarkers(project, sceneId);
  const id = spec.id ?? `marker-${newId()}`;
  if (markers.some((m) => m.id === id)) throw new Error(`A marker "${id}" already exists there.`);
  return { project: withSceneMarkers(project, sceneId, [...markers, { id, time: spec.time, label }]), id };
}

function markerIndex(markers: TimeMarker[], ref: string): number {
  const i = markers.findIndex((m) => m.id === ref);
  if (i >= 0) return i;
  const byLabel = markers.filter((m) => m.label.toLowerCase() === ref.toLowerCase());
  if (byLabel.length > 1) throw new Error(`Several markers are labeled "${ref}"; use the id.`);
  if (byLabel.length === 1) return markers.indexOf(byLabel[0]);
  throw new Error(`No marker "${ref}" (markers: ${markers.map((m) => `${m.id} "${m.label}" @${m.time}s`).join(', ') || 'none'}).`);
}

/** Move or rename a marker (by id or exact label). */
export function updateMarker(project: Project, ref: string, patch: { time?: number; label?: string }, scene?: string | number): Project {
  const sceneId = sceneIdOf(project, scene);
  const markers = sceneMarkers(project, sceneId);
  const i = markerIndex(markers, ref);
  const next = { ...markers[i] };
  if (patch.time !== undefined) {
    if (!Number.isFinite(patch.time) || patch.time < 0) throw new Error('A marker needs a time of 0 seconds or more.');
    next.time = patch.time;
  }
  if (patch.label !== undefined) {
    if (!patch.label.trim()) throw new Error('A marker needs a label.');
    next.label = patch.label.trim();
  }
  return withSceneMarkers(project, sceneId, markers.map((m, j) => (j === i ? next : m)));
}

/** Remove a marker (by id or exact label). */
export function removeMarker(project: Project, ref: string, scene?: string | number): Project {
  const sceneId = sceneIdOf(project, scene);
  const markers = sceneMarkers(project, sceneId);
  const i = markerIndex(markers, ref);
  return withSceneMarkers(project, sceneId, markers.filter((_, j) => j !== i));
}

/** The time of a marker (by id or exact label): handy for keying "at the beat". */
export function markerTime(project: Project, ref: string, scene?: string | number): number {
  const markers = sceneMarkers(project, sceneIdOf(project, scene));
  return markers[markerIndex(markers, ref)].time;
}

