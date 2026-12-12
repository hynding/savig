/** Groups and symbols for agents (roadmap 15 slice 2, spec 2026-12-12-agent-tooling): group /
 *  ungroup, convert to symbol, place an instance, and edit inside a symbol. Mirrors the editor's
 *  groupSymbolSlice (same anchors, same baking) so a document built here behaves the same when a
 *  person opens it. Pure; operates on `project.objects` (MCP scopes it with `withScene` /
 *  `withSymbol`); fails loud on bad references. */
import {
  DEFAULT_TRANSFORM,
  bakeGroupIntoChild,
  createGroupObject,
  createSceneObject,
  createSymbolAsset,
  newId,
  sampleObject,
  symbolContains,
} from '@savig/engine';
import type { Project, SceneObject, SymbolAsset } from '@savig/engine';
import { resolveObjectAnchor, sceneContentAABB } from '@savig/interaction';

function requireTopLevel(project: Project, ids: string[], what: string): SceneObject[] {
  if (ids.length === 0) throw new Error(`savig/core: ${what} needs at least one object`);
  const byId = new Map(project.objects.map((o) => [o.id, o] as const));
  return [...new Set(ids)].map((id) => {
    const o = byId.get(id);
    if (!o) throw new Error(`savig/core: no object with id "${id}"`);
    if (o.parentId) throw new Error(`savig/core: "${id}" is inside a group; ${what} takes top-level objects`);
    if (o.frameKeyId) throw new Error(`savig/core: "${id}" is drawn on a frame-by-frame key; ${what} takes ordinary objects`);
    return o;
  });
}

/** `ids` plus every descendant (group / frame layer / bone subtrees). */
function withDescendants(objects: SceneObject[], ids: Iterable<string>): Set<string> {
  const set = new Set(ids);
  for (let grew = true; grew; ) {
    grew = false;
    for (const o of objects) {
      if (o.parentId && set.has(o.parentId) && !set.has(o.id)) {
        set.add(o.id);
        grew = true;
      }
    }
  }
  return set;
}

/** Bounding box of `members` (top-level objects, their subtrees inside `objects`) at time 0. */
function contentBox(project: Project, objects: SceneObject[], members: Set<string>) {
  return sceneContentAABB(objects.filter((o) => members.has(o.id)), project.assets, 0);
}

function takenId(project: Project, id: string): boolean {
  return project.objects.some((o) => o.id === id);
}

/** Put top-level objects in a new group, anchored at their bounding-box centre and stacked where
 *  the top-most member was. Groups nest: a member may itself be a group. Nothing moves. */
export function groupObjects(project: Project, ids: string[], opts: { id?: string; name?: string } = {}): { project: Project; id: string } {
  const targets = requireTopLevel(project, ids, 'group');
  const id = opts.id ?? newId();
  if (takenId(project, id)) throw new Error(`savig/core: object id "${id}" is taken`);
  const box = contentBox(project, project.objects, withDescendants(project.objects, targets.map((t) => t.id)));
  const group = createGroupObject({
    id,
    name: opts.name ?? 'Group',
    anchorX: box ? (box.minX + box.maxX) / 2 : 0,
    anchorY: box ? (box.minY + box.maxY) / 2 : 0,
    zOrder: Math.max(...targets.map((o) => o.zOrder)) + 1,
  });
  const members = new Set(targets.map((t) => t.id));
  return { project: { ...project, objects: [...project.objects.map((o) => (members.has(o.id) ? { ...o, parentId: id } : o)), group] }, id };
}

/** Dissolve groups: each child takes on its group's transform (as at time 0; a group's own
 *  keyframes are dropped, as in the editor) and moves up to the group's parent. Frame-by-frame
 *  layers and bones can't be ungrouped. Returns the freed children's ids. */
export function ungroupObjects(project: Project, groupIds: string[]): { project: Project; ids: string[] } {
  if (groupIds.length === 0) throw new Error('savig/core: ungroup needs at least one group');
  const groups = groupIds.map((id) => {
    const g = project.objects.find((o) => o.id === id);
    if (!g) throw new Error(`savig/core: no object with id "${id}"`);
    if (!g.isGroup) throw new Error(`savig/core: "${id}" is not a group`);
    if (g.frames) throw new Error(`savig/core: "${id}" is a frame-by-frame layer; it can't be ungrouped`);
    if (g.bone) throw new Error(`savig/core: "${id}" is a bone; it can't be ungrouped`);
    return g;
  });
  const byId = new Map(groups.map((g) => [g.id, g] as const));
  const freed: string[] = [];
  const objects = project.objects
    .map((o) => {
      if (!o.parentId || !byId.has(o.parentId)) return o;
      const group = byId.get(o.parentId)!;
      const asset = project.assets.find((a) => a.id === o.assetId);
      const r = resolveObjectAnchor(o, asset, sampleObject(o, 0, asset?.kind === 'vector' ? asset.primitive : undefined));
      if (!byId.has(o.id)) freed.push(o.id);
      // Reparent to the first ancestor that survives this call (nested groups dissolved together).
      let survivor = group.parentId;
      let outermost = group;
      const seen = new Set<string>();
      while (survivor && byId.has(survivor) && !seen.has(survivor)) {
        seen.add(survivor);
        outermost = byId.get(survivor)!;
        survivor = outermost.parentId;
      }
      const baked: SceneObject = { ...bakeGroupIntoChild(group, o, r ? r.anchorX : o.anchorX, r ? r.anchorY : o.anchorY), parentId: survivor };
      if (survivor === undefined) delete baked.parentId;
      if (outermost.frameKeyId !== undefined) baked.frameKeyId = outermost.frameKeyId;
      return baked;
    })
    .filter((o) => !byId.has(o.id));
  return { project: { ...project, objects }, ids: freed };
}

export interface CreateSymbolOpts {
  /** Id for the new symbol asset (default: generated). */
  symbolId?: string;
  /** Id for the instance left in their place (default: generated). */
  instanceId?: string;
  name?: string;
  /** Make it a button symbol (Up/Over/Down/Hit). */
  button?: boolean;
}

/** Move top-level objects (with their subtrees) into a new symbol in the library and leave one
 *  instance of it where they were. The instance pivots about the content's centre and draws
 *  exactly as before. */
export function createSymbol(project: Project, ids: string[], opts: CreateSymbolOpts = {}): { project: Project; symbolId: string; instanceId: string } {
  const targets = requireTopLevel(project, ids, 'a symbol');
  const symbolId = opts.symbolId ?? newId();
  const instanceId = opts.instanceId ?? newId();
  if (project.assets.some((a) => a.id === symbolId)) throw new Error(`savig/core: asset id "${symbolId}" is taken`);
  if (takenId(project, instanceId)) throw new Error(`savig/core: object id "${instanceId}" is taken`);
  const members = withDescendants(project.objects, targets.map((t) => t.id));
  const box = contentBox(project, project.objects, members);
  const name = opts.name ?? (opts.button ? 'Button' : 'Symbol');
  const base = createSymbolAsset({
    id: symbolId,
    name,
    objects: project.objects.filter((o) => members.has(o.id)),
    width: box ? box.maxX - box.minX : 0,
    height: box ? box.maxY - box.minY : 0,
  });
  const symbol: SymbolAsset = opts.button ? { ...base, button: true } : base;
  const instance = createSceneObject(symbolId, {
    id: instanceId,
    name,
    zOrder: Math.max(...targets.map((o) => o.zOrder)) + 1,
    anchorX: box ? (box.minX + box.maxX) / 2 : 0,
    anchorY: box ? (box.minY + box.maxY) / 2 : 0,
  });
  return {
    project: { ...project, assets: [...project.assets, symbol], objects: [...project.objects.filter((o) => !members.has(o.id)), instance] },
    symbolId,
    instanceId,
  };
}

function requireSymbol(project: Project, symbolId: string): SymbolAsset {
  const a = project.assets.find((x) => x.id === symbolId);
  if (!a || a.kind !== 'symbol') throw new Error(`savig/core: no symbol with id "${symbolId}"`);
  return a;
}

/** Place a new instance of a library symbol on top. With x/y, the content's centre lands there;
 *  without, the instance draws where the symbol's content sits. Inside a symbol (`insideSymbolId`)
 *  a symbol that would end up containing itself is refused. */
export function placeInstance(
  project: Project,
  symbolId: string,
  opts: { id?: string; name?: string; x?: number; y?: number; insideSymbolId?: string } = {},
): { project: Project; id: string } {
  const symbol = requireSymbol(project, symbolId);
  const inside = opts.insideSymbolId;
  if (inside && (inside === symbolId || symbolContains(symbolId, inside, project.assets))) {
    throw new Error(`savig/core: "${symbolId}" can't go inside "${inside}"; it would contain itself`);
  }
  const id = opts.id ?? newId();
  if (takenId(project, id)) throw new Error(`savig/core: object id "${id}" is taken`);
  const box = sceneContentAABB(symbol.objects, project.assets, 0);
  const cx = box ? (box.minX + box.maxX) / 2 : 0;
  const cy = box ? (box.minY + box.maxY) / 2 : 0;
  const zOrder = project.objects.reduce((m, o) => Math.max(m, o.zOrder), -1) + 1;
  const instance = createSceneObject(symbolId, {
    id,
    name: opts.name ?? `${symbol.name} ${zOrder + 1}`,
    zOrder,
    anchorX: cx,
    anchorY: cy,
    base: { ...DEFAULT_TRANSFORM, x: opts.x !== undefined ? opts.x - cx : 0, y: opts.y !== undefined ? opts.y - cy : 0 },
  });
  return { project: { ...project, objects: [...project.objects, instance] }, id };
}

/** Run `fn` with a view whose `objects` are symbol `symbolId`'s contents (the timeline inside the
 *  symbol), then write the edited contents back into the symbol. Every instance shows the edit. */
export function withSymbol<T extends { project: Project }>(project: Project, symbolId: string, fn: (p: Project) => T): T {
  const symbol = requireSymbol(project, symbolId);
  const view: Project = { ...project, objects: symbol.objects, scenes: undefined };
  const r = fn(view);
  const edited = r.project.assets.find((a) => a.id === symbolId);
  if (!edited || edited.kind !== 'symbol') throw new Error(`savig/core: symbol "${symbolId}" was removed while editing inside it`);
  const assets = r.project.assets.map((a) =>
    a.id === symbolId ? { ...edited, objects: r.project.objects } : a,
  );
  const merged: Project = { ...project, assets };
  if (r.project.motionPresets) merged.motionPresets = r.project.motionPresets;
  else delete merged.motionPresets;
  return { ...r, project: merged };
}
