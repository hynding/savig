import type { Asset, Project, Scene, SceneObject } from '@savig/engine';

// Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design): load-time check.
// `followId` must be a string naming another object in the same objects list (the root scene,
// a scene or a symbol); anything else drops the field. Loops are left alone: every chain walker
// stops at an object it has already seen.
function sanitizeList(objects: SceneObject[]): SceneObject[] {
  if (!Array.isArray(objects) || !objects.some((o) => o && 'followId' in o)) return objects;
  const ids = new Set(objects.map((o) => o?.id));
  let changed = false;
  const out = objects.map((o) => {
    if (!o || !('followId' in o)) return o;
    const f = (o as { followId?: unknown }).followId;
    if (typeof f === 'string' && f !== o.id && ids.has(f)) return o;
    changed = true;
    const rest = { ...o };
    delete rest.followId;
    return rest;
  });
  return changed ? out : objects;
}

export function sanitizeFollow(project: Project): Project {
  const objects = sanitizeList(project.objects);
  let scenes = project.scenes;
  if (Array.isArray(scenes)) {
    const next = scenes.map((sc: Scene) => {
      const objs = sanitizeList(sc.objects);
      return objs === sc.objects ? sc : { ...sc, objects: objs };
    });
    if (next.some((sc, i) => sc !== scenes![i])) scenes = next;
  }
  let assets = project.assets;
  if (Array.isArray(assets)) {
    const next = assets.map((a: Asset) => {
      if (!a || a.kind !== 'symbol') return a;
      const objs = sanitizeList(a.objects);
      return objs === a.objects ? a : { ...a, objects: objs };
    });
    if (next.some((a, i) => a !== assets[i])) assets = next;
  }
  if (objects === project.objects && scenes === project.scenes && assets === project.assets) return project;
  return { ...project, objects, assets, ...(scenes !== undefined ? { scenes } : {}) };
}
