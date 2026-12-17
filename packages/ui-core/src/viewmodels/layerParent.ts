// Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design): the Inspector's Parent
// picker for the selected object — what it follows, what it could follow, and who follows it.
import { followCandidates, followersOf } from '@savig/engine';
import { selectActiveObjects, type EditorState } from '@savig/editor-state';

export interface LayerParentVM {
  /** The id it follows now, or '' for none (also when the target is gone). */
  followId: string;
  /** Objects it may follow (never itself, its own followers or anything that would loop). */
  options: { id: string; name: string }[];
  /** Grouped objects follow their group; the picker is off for them. */
  grouped: boolean;
  /** Names of the objects that follow this one, for the hint line. */
  followers: string[];
}

export function layerParentVM(s: EditorState, objectId: string): LayerParentVM | null {
  const objects = selectActiveObjects(s);
  const obj = objects.find((o) => o.id === objectId);
  if (!obj) return null;
  const grouped = !!obj.parentId;
  const current = obj.followId && objects.some((o) => o.id === obj.followId) ? obj.followId : '';
  const options = grouped ? [] : followCandidates(objects, objectId).map((o) => ({ id: o.id, name: o.name || o.id }));
  // The current parent stays listed even if a later edit would make it a loop, so the select shows it.
  if (current && !options.some((o) => o.id === current)) {
    const p = objects.find((o) => o.id === current)!;
    options.unshift({ id: p.id, name: p.name || p.id });
  }
  return {
    followId: current,
    options,
    grouped,
    followers: followersOf(objects, objectId).map((o) => o.name || o.id),
  };
}
