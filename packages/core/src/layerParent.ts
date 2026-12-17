// Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design), agent surface. Fail loud.
import { followersOf, followRefusal, setFollow, type Project } from '@savig/engine';

export interface ParentLayerOptions {
  /** Keep the object where it is on screen at `time` by re-expressing its transform (and keys)
   *  in the parent's space. Default true. False writes the link as-is: its x / y / rotation /
   *  scale are then read in the parent's space unchanged. */
  keepPlace?: boolean;
  /** The moment whose look is kept (seconds, default 0). */
  time?: number;
}

const REFUSALS = {
  missing: 'is not in this scene',
  self: "can't follow itself",
  grouped: 'is inside a group (a grouped object follows its group; follow with the group instead)',
  loop: 'would loop (the parent already follows it)',
} as const;

/** Make object `id` follow `parentId`'s move, turn and scale without grouping (null stops it). */
export function setParentLayer(project: Project, id: string, parentId: string | null, opts: ParentLayerOptions = {}): Project {
  const child = project.objects.find((o) => o.id === id);
  if (!child) throw new Error(`savig/core: no object "${id}"`);
  if (parentId !== null) {
    if (typeof parentId !== 'string' || !parentId) throw new Error('savig/core: parent must be an object id or null');
    const refusal = followRefusal(project.objects, id, parentId);
    if (refusal) throw new Error(`savig/core: "${id}" can't follow "${parentId}": ${refusal === 'missing' && !project.objects.some((o) => o.id === parentId) ? `no object "${parentId}"` : `"${id}" ${REFUSALS[refusal]}`}`);
  }
  if ((child.followId ?? null) === parentId) return project;
  const time = opts.time ?? 0;
  if (!Number.isFinite(time) || time < 0) throw new Error('savig/core: time must be a number >= 0');
  if (opts.keepPlace === false) {
    return {
      ...project,
      objects: project.objects.map((o) => {
        if (o.id !== id) return o;
        const out = { ...o };
        if (parentId === null) delete out.followId;
        else out.followId = parentId;
        return out;
      }),
    };
  }
  const objects = setFollow(project.objects, id, parentId, time, project.assets);
  return objects ? { ...project, objects } : project;
}

/** Who follows whom in the current objects list: `[{ id, follows }]`, plus each parent's followers. */
export function parentLayers(project: Project): { id: string; follows: string; followers: string[] }[] {
  return project.objects
    .filter((o) => o.followId && !o.parentId)
    .map((o) => ({ id: o.id, follows: o.followId!, followers: followersOf(project.objects, o.id).map((f) => f.id) }));
}
