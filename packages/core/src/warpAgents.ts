/** Asset Warp pins and painted bone weights for agents (roadmap 18). Root-scene objects; fail loud. */
import {
  addWarpPin,
  moveWarpPin,
  newId,
  paintWeightsDab,
  removeWarpPin,
  skinnedPath,
  skinWeightsProblem,
  type PathPoint,
  type Project,
  type SceneObject,
  type WeightPaintMode,
} from '@savig/engine';

function objectOf(project: Project, id: string): SceneObject {
  const o = project.objects.find((x) => x.id === id);
  if (!o) throw new Error(`savig/core: no object "${id}"`);
  return o;
}
const put = (project: Project, next: SceneObject): Project => ({ ...project, objects: project.objects.map((o) => (o.id === next.id ? next : o)) });
const finitePt = (p: PathPoint, what: string) => {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error(`savig/core: ${what} needs finite x and y`);
};

/** Pin drawing `objectId` at local point `at` (its own coordinates; a rect's top-left is 0,0). */
export function addPin(project: Project, objectId: string, at: PathPoint, opts: { id?: string; time?: number } = {}): { project: Project; id: string } {
  finitePt(at, 'a pin');
  const id = opts.id ?? newId();
  const r = addWarpPin(project.objects, project.assets, objectId, at, { id, time: opts.time ?? 0 });
  if ('error' in r) throw new Error(`savig/core: ${r.error}`);
  return { project: { ...project, objects: r.objects, assets: r.assets }, id };
}

/** Move a pin (local coords); with `time` the move is keyed there, so the bend animates. */
export function movePin(project: Project, objectId: string, pinId: string, to: PathPoint, opts: { time?: number } = {}): Project {
  finitePt(to, 'a pin');
  try {
    return put(project, moveWarpPin(objectOf(project, objectId), pinId, to, opts.time));
  } catch (e) {
    throw new Error(`savig/core: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function removePin(project: Project, objectId: string, pinId: string): Project {
  try {
    return put(project, removeWarpPin(objectOf(project, objectId), pinId));
  } catch (e) {
    throw new Error(`savig/core: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function skinned(project: Project, objectId: string) {
  const o = objectOf(project, objectId);
  const a = project.assets.find((x) => x.id === o.assetId);
  if (!o.skin || a?.kind !== 'vector' || !a.path) throw new Error(`savig/core: "${objectId}" is not bound to bones (bind_skin first)`);
  return { o, path: a.path, skin: o.skin };
}

/** One weight-brush dab on skinned drawing `objectId` for bone `boneId`, at local `at` (positions
 *  as posed at `time`, default 0). Returns the project and how many nodes changed. */
export function paintSkinWeights(
  project: Project,
  objectId: string,
  boneId: string,
  at: PathPoint,
  opts: { radius: number; strength?: number; mode?: WeightPaintMode; time?: number },
): { project: Project; changed: number } {
  finitePt(at, 'the brush');
  const { o, path, skin } = skinned(project, objectId);
  const b = skin.bones.indexOf(boneId);
  if (b < 0) throw new Error(`savig/core: "${boneId}" is not one of this skin's bones (${skin.bones.join(', ')})`);
  if (!(Number.isFinite(opts.radius) && opts.radius > 0)) throw new Error('savig/core: radius must be a positive number');
  const strength = opts.strength ?? 0.5;
  if (!(Number.isFinite(strength) && strength > 0 && strength <= 1)) throw new Error('savig/core: strength must be in (0, 1]');
  const mode = opts.mode ?? 'add';
  if (!['add', 'remove', 'smooth'].includes(mode)) throw new Error('savig/core: mode must be add, remove or smooth');
  const nodes = skinnedPath(project.objects, o, path, opts.time ?? 0).nodes.map((n) => n.anchor);
  const weights = paintWeightsDab(skin.weights, nodes, b, at, opts.radius, strength, mode, path.closed);
  const changed = weights.filter((r, i) => r !== skin.weights[i]).length;
  return { project: changed ? put(project, { ...o, skin: { ...skin, weights } }) : project, changed };
}

/** Replace every weight (one row per node, one weight per bone in the skin's order, rows sum to 1). */
export function setSkinWeights(project: Project, objectId: string, weights: number[][]): Project {
  const { o, path, skin } = skinned(project, objectId);
  const problem = skinWeightsProblem(skin, path.nodes.length, weights);
  if (problem) throw new Error(`savig/core: ${problem}`);
  return put(project, { ...o, skin: { ...skin, weights: weights.map((r) => [...r]) } });
}

/** A skin's bones and per-node weights, with each node's rest position. */
export function getSkinWeights(project: Project, objectId: string): { bones: string[]; nodes: { x: number; y: number; weights: number[] }[] } {
  const { path, skin } = skinned(project, objectId);
  return { bones: [...skin.bones], nodes: path.nodes.map((n, i) => ({ x: n.anchor.x, y: n.anchor.y, weights: [...skin.weights[i]] })) };
}
