/** Headless Break Apart and Distribute to Layers (roadmap 16): the same scene edits as the
 *  editor's Modify menu, over the root scene (wrap in `withScene` for another scene). Text
 *  positions and outlines come from the registered text metrics (`installNodeTextMetrics` in
 *  `@savig/core/node` registers resvg ones); without them letters use an estimated advance and
 *  outlining is skipped. Fail loud when nothing could be done. */
import { breakApart as breakApartObjects, distributeToLayers as distributeObjects, type SceneEditResult } from '@savig/interaction';
import type { Project } from '@savig/engine';

export interface SceneEditReport {
  project: Project;
  /** The objects made or moved (what the editor would select). */
  ids: string[];
  notes: string[];
  skipped: { id: string; reason: string }[];
}

function checkIds(project: Project, ids: string[], verb: string): void {
  if (!Array.isArray(ids) || ids.length === 0) throw new Error(`savig/core: ${verb} needs at least one object id`);
  for (const id of ids) {
    if (!project.objects.some((o) => o.id === id)) throw new Error(`savig/core: no object with id "${id}"`);
  }
}

function report(project: Project, r: SceneEditResult, verb: string): SceneEditReport {
  if (r.selected.length === 0) {
    const why = r.skipped.map((s) => `"${s.id}": ${s.reason}`).join('; ');
    throw new Error(`savig/core: nothing to ${verb}${why ? ` (${why})` : ''}`);
  }
  return { project: { ...project, objects: r.objects, assets: r.assets }, ids: r.selected, notes: r.notes, skipped: r.skipped };
}

/** Break apart: groups ungroup, symbol instances become editable groups of copies, texts split
 *  into letters, one-letter texts become filled outlines. `toShapes` takes texts all the way to
 *  outlines in one call (letters, then each letter's outline). */
export function breakApart(project: Project, ids: string[], opts: { toShapes?: boolean; time?: number } = {}): SceneEditReport {
  checkIds(project, ids, 'break apart');
  const first = breakApartObjects(project.objects, project.assets, ids, { time: opts.time });
  let out = report(project, first, 'break apart');
  if (opts.toShapes) {
    const textIds = out.ids.filter((id) => {
      const o = out.project.objects.find((x) => x.id === id);
      return out.project.assets.find((a) => a.id === o?.assetId)?.kind === 'text';
    });
    if (textIds.length > 0) {
      const second = breakApartObjects(out.project.objects, out.project.assets, textIds, { time: opts.time });
      const done = new Set(second.selected);
      out = {
        project: { ...out.project, objects: second.objects, assets: second.assets },
        ids: out.ids,
        notes: [...new Set([...out.notes, ...second.notes])],
        skipped: [...out.skipped, ...second.skipped.filter((s) => !done.has(s.id))],
      };
    }
  }
  return out;
}

/** Distribute to layers: move objects (or a group's children) out of their groups to the top
 *  level, one Layers row each, keeping their look; instances take their symbol's name. */
export function distributeToLayers(project: Project, ids: string[], opts: { time?: number } = {}): SceneEditReport {
  checkIds(project, ids, 'distribute to layers');
  return report(project, distributeObjects(project.objects, project.assets, ids, { time: opts.time }), 'distribute to layers');
}
