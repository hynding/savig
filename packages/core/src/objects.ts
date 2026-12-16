/** Editing EXISTING objects headlessly (roadmap 15 slice 1, spec 2026-12-12-agent-files-editing):
 *  find by name, rename, show/hide/lock, move/scale/rotate the static base, restyle, duplicate,
 *  and restack. The builders in `build.ts` mostly ADD things; these let an agent change what is
 *  already in a document it opened. All pure; unknown ids throw so the agent hears about typos. */
import { duplicateObject, hasTag, newId, reorderObjects, STROKE_SCALE_MODES, type ReorderOp } from '@savig/engine';
import type { Asset, Project, SceneObject, TextAsset, VectorAsset, VectorStyle } from '@savig/engine';

export interface ObjectRow {
  id: string;
  name: string;
  /** vector | text | image | svg | symbol | group | frames | bone | unknown */
  kind: string;
  zOrder: number;
  parentId?: string;
  hidden?: boolean;
  locked?: boolean;
  /** Roadmap 15 slice 7. */
  tags?: string[];
  notes?: string;
}

export interface FindQuery {
  /** Case-insensitive substring of the object's name OR id. */
  name?: string;
  /** Exact kind, as in `ObjectRow.kind`. */
  kind?: string;
  /** Only the direct children of this group / frame layer / bone. */
  parentId?: string;
  /** Only objects carrying this tag (case-insensitive, whole tag). */
  tag?: string;
  /** Case-insensitive substring of the name, id, notes or any tag. */
  text?: string;
}

function kindOf(project: Project, o: SceneObject): string {
  if (o.isGroup) return o.frames ? 'frames' : o.bone ? 'bone' : 'group';
  const a = project.assets.find((x) => x.id === o.assetId);
  return a ? a.kind : 'unknown';
}

function requireObject(project: Project, id: string): SceneObject {
  const o = project.objects.find((x) => x.id === id);
  if (!o) throw new Error(`No object "${id}". Use find_objects or describe to see the ids.`);
  return o;
}

/** Every object (in the given project view: root or one scene), front-most last, filtered by `query`. */
export function findObjects(project: Project, query: FindQuery = {}): ObjectRow[] {
  const needle = query.name?.toLowerCase();
  const text = query.text?.trim().toLowerCase();
  const inText = (o: SceneObject) =>
    !text ||
    [o.name, o.id, o.notes ?? '', ...(o.tags ?? [])].some((v) => v.toLowerCase().includes(text));
  return [...project.objects]
    .sort((a, b) => a.zOrder - b.zOrder)
    .filter((o) => !needle || o.name.toLowerCase().includes(needle) || o.id.toLowerCase().includes(needle))
    .filter((o) => query.parentId === undefined || o.parentId === query.parentId)
    .filter((o) => query.tag === undefined || hasTag(o.tags, query.tag))
    .filter(inText)
    .map((o) => {
      const row: ObjectRow = { id: o.id, name: o.name, kind: kindOf(project, o), zOrder: o.zOrder };
      if (o.parentId) row.parentId = o.parentId;
      if (o.hidden) row.hidden = true;
      if (o.locked) row.locked = true;
      if (o.tags?.length) row.tags = o.tags;
      if (o.notes) row.notes = o.notes;
      return row;
    })
    .filter((r) => query.kind === undefined || r.kind === query.kind);
}

function mapObject(project: Project, id: string, fn: (o: SceneObject) => SceneObject): Project {
  requireObject(project, id);
  return { ...project, objects: project.objects.map((o) => (o.id === id ? fn(o) : o)) };
}

export function renameObject(project: Project, id: string, name: string): Project {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('A name cannot be empty.');
  return mapObject(project, id, (o) => ({ ...o, name: trimmed }));
}

export interface ObjectPatch {
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  /** Static base transform (used where the property has no keyframes). */
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  opacity?: number;
}

const BASE_KEYS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'] as const;

/** Patch an object's name, visibility, lock and static base transform in one step. A base value on
 *  a property that has keyframes is stored but does not show (the keyframes win), so the result
 *  lists those properties for the caller to warn about. */
export function updateObject(project: Project, id: string, patch: ObjectPatch): { project: Project; shadowed: string[] } {
  const obj = requireObject(project, id);
  for (const k of BASE_KEYS) {
    const v = patch[k];
    if (v !== undefined && !Number.isFinite(v)) throw new Error(`${k} must be a finite number.`);
  }
  if (patch.name !== undefined && !patch.name.trim()) throw new Error('A name cannot be empty.');
  const base = { ...obj.base };
  const shadowed: string[] = [];
  for (const k of BASE_KEYS) {
    const v = patch[k];
    if (v === undefined) continue;
    base[k] = v;
    if (obj.tracks[k]?.length) shadowed.push(k);
  }
  const next: SceneObject = { ...obj, base };
  if (patch.name !== undefined) next.name = patch.name.trim();
  if (patch.hidden !== undefined) {
    if (patch.hidden) next.hidden = true;
    else delete next.hidden;
  }
  if (patch.locked !== undefined) {
    if (patch.locked) next.locked = true;
    else delete next.locked;
  }
  return { project: { ...project, objects: project.objects.map((o) => (o.id === id ? next : o)) }, shadowed };
}

export interface StylePatch {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: VectorStyle['strokeLinecap'];
  strokeLinejoin?: VectorStyle['strokeLinejoin'];
  /** Shapes only (roadmap 19): how the stroke's thickness follows the object's scale; 'normal' clears it. */
  strokeScale?: 'normal' | NonNullable<VectorStyle['strokeScale']>;
  /** Text only. */
  fontSize?: number;
  fontFamily?: string;
  textAnchor?: TextAsset['textAnchor'];
  content?: string;
}

const TEXT_ONLY = ['fontSize', 'fontFamily', 'textAnchor', 'content'] as const;

/** Restyle a vector shape or a text object (its asset is 1:1 with the object). Setting `fill` /
 *  `stroke` on a shape drops that paint's gradient so the flat color shows. Returns the color
 *  properties still governed by a color/gradient track, which keep animating over the new color. */
export function setStyle(project: Project, id: string, patch: StylePatch): { project: Project; animated: string[] } {
  const obj = requireObject(project, id);
  const asset = obj.isGroup ? undefined : project.assets.find((a) => a.id === obj.assetId);
  if (!asset || (asset.kind !== 'vector' && asset.kind !== 'text')) {
    throw new Error(`"${id}" is a ${kindOf(project, obj)}; only shapes and text have a style.`);
  }
  if (patch.strokeWidth !== undefined && !(Number.isFinite(patch.strokeWidth) && patch.strokeWidth >= 0)) {
    throw new Error('strokeWidth must be a number >= 0.');
  }
  if (patch.fontSize !== undefined && !(Number.isFinite(patch.fontSize) && patch.fontSize > 0)) {
    throw new Error('fontSize must be a number > 0.');
  }
  let nextAsset: Asset;
  if (asset.kind === 'vector') {
    const bad = TEXT_ONLY.filter((k) => patch[k] !== undefined);
    if (bad.length) throw new Error(`${bad.join(', ')} only apply to text.`);
    const style: VectorStyle = { ...asset.style };
    if (patch.fill !== undefined) {
      style.fill = patch.fill;
      delete style.fillGradient;
    }
    if (patch.stroke !== undefined) {
      style.stroke = patch.stroke;
      delete style.strokeGradient;
    }
    if (patch.strokeWidth !== undefined) style.strokeWidth = patch.strokeWidth;
    if (patch.strokeLinecap !== undefined) style.strokeLinecap = patch.strokeLinecap;
    if (patch.strokeLinejoin !== undefined) style.strokeLinejoin = patch.strokeLinejoin;
    if (patch.strokeScale !== undefined) {
      if (patch.strokeScale === 'normal') delete style.strokeScale;
      else if (STROKE_SCALE_MODES.includes(patch.strokeScale)) style.strokeScale = patch.strokeScale;
      else throw new Error('strokeScale must be normal, none, horizontal, vertical or hairline.');
    }
    nextAsset = { ...asset, style } satisfies VectorAsset;
  } else {
    if (patch.strokeLinecap !== undefined || patch.strokeLinejoin !== undefined || patch.strokeScale !== undefined) throw new Error('strokeLinecap/strokeLinejoin/strokeScale only apply to shapes.');
    const t: TextAsset = { ...asset };
    if (patch.fill !== undefined) t.fill = patch.fill;
    if (patch.stroke !== undefined) t.stroke = patch.stroke;
    if (patch.strokeWidth !== undefined) t.strokeWidth = patch.strokeWidth;
    if (patch.fontSize !== undefined) t.fontSize = patch.fontSize;
    if (patch.fontFamily !== undefined) t.fontFamily = patch.fontFamily;
    if (patch.textAnchor !== undefined) t.textAnchor = patch.textAnchor;
    if (patch.content !== undefined) t.content = patch.content;
    nextAsset = t;
  }
  const animated: string[] = [];
  for (const p of ['fill', 'stroke'] as const) {
    if (patch[p] !== undefined && (obj.colorTracks?.[p]?.length || obj.gradientTracks?.[p]?.length)) animated.push(p);
  }
  return { project: { ...project, assets: project.assets.map((a) => (a.id === asset.id ? nextAsset : a)) }, animated };
}

/** Duplicate objects (a group / frame layer / bone takes its whole subtree along). Each copy is
 *  named "<name> copy", top-level copies are offset by `offset` (default 10) in x and y, and copies
 *  stack above everything in their original order. References INSIDE the copied set (parent, mask,
 *  skin bones, boolean operands) point at the copies; references outside it are kept. */
export function duplicateObjects(
  project: Project,
  ids: string[],
  opts: { offset?: number; newId?: () => string } = {},
): { project: Project; ids: string[]; idMap: Record<string, string> } {
  if (ids.length === 0) throw new Error('Give at least one object id.');
  for (const id of ids) requireObject(project, id);
  const mkId = opts.newId ?? newId;
  const offset = opts.offset ?? 10;
  const chosen = new Set(ids);
  for (let changed = true; changed; ) {
    changed = false;
    for (const o of project.objects) {
      if (o.parentId && chosen.has(o.parentId) && !chosen.has(o.id)) {
        chosen.add(o.id);
        changed = true;
      }
    }
  }
  const sources = project.objects.filter((o) => chosen.has(o.id)).sort((a, b) => a.zOrder - b.zOrder);
  const idMap: Record<string, string> = {};
  for (const o of sources) idMap[o.id] = mkId();
  const remap = (id: string): string => idMap[id] ?? id;
  let z = project.objects.reduce((m, o) => Math.max(m, o.zOrder), -1) + 1;
  const newAssets: Asset[] = [];
  const copies: SceneObject[] = [];
  for (const src of sources) {
    const isRoot = !src.parentId || !chosen.has(src.parentId);
    const asset = src.isGroup ? undefined : project.assets.find((a) => a.id === src.assetId);
    const { object, clonedAsset } = duplicateObject(src, asset, { objectId: idMap[src.id], assetId: mkId() }, isRoot ? offset : 0);
    if (!isRoot) {
      object.parentId = remap(src.parentId!);
      object.name = src.name; // children keep their names inside the copied group
      object.base = { ...src.base };
    } else if (src.parentId) {
      object.parentId = src.parentId; // a copied child stays in its group
    }
    if (object.maskedBy) object.maskedBy = remap(object.maskedBy);
    if (object.skin) object.skin = { ...object.skin, bones: object.skin.bones.map(remap) };
    if (object.boolean) object.boolean = { ...object.boolean, operandIds: object.boolean.operandIds.map(remap) };
    object.zOrder = z++;
    copies.push(object);
    if (clonedAsset) newAssets.push(clonedAsset);
  }
  return {
    project: { ...project, assets: [...project.assets, ...newAssets], objects: [...project.objects, ...copies] },
    ids: ids.map((id) => idMap[id]),
    idMap,
  };
}

/** Restack one object: front | forward | backward | back. */
export function arrangeObject(project: Project, id: string, op: ReorderOp): Project {
  requireObject(project, id);
  const objects = reorderObjects(project.objects, id, op);
  return objects === project.objects ? project : { ...project, objects };
}
