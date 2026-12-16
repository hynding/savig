// Library management (roadmap 17, spec 2026-12-15-library-management): use counts for every library
// item, unused items (not reachable from the timeline), deleting them, duplicating and creating
// symbols, replacing a bitmap's pixels and bitmap smoothing. Pure Project -> Project operations
// shared by the editor store and @savig/core.
import { createSymbolAsset, newId } from './project';
import type { Asset, ImageAsset, Project, SceneObject, SymbolAsset } from './types';

/** Asset kinds the Library lists. Vector and text assets are 1:1 with their object. */
export const LIBRARY_KINDS = ['svg', 'image', 'audio', 'data', 'symbol'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

export function isLibraryAsset(a: Asset): boolean {
  return (LIBRARY_KINDS as readonly string[]).includes(a.kind);
}

/** The objects of the main timeline: every scene's, or the single-scene list. */
function timelineObjects(project: Project): SceneObject[][] {
  return project.scenes ? project.scenes.map((s) => s.objects) : [project.objects];
}

/** Assets an object reads: its own asset and the data tables its drivers read. */
function objectRefs(o: SceneObject): string[] {
  const refs = o.assetId ? [o.assetId] : [];
  for (const d of Object.values(o.drivers ?? {})) if (d?.source.kind === 'data') refs.push(d.source.assetId);
  return refs;
}

/** How many times each library item is used: objects placing it (on the timeline or inside any
 *  symbol), audio clips playing it and drivers reading it. Every library item has an entry. */
export function libraryUseCounts(project: Project): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of project.assets) if (isLibraryAsset(a)) counts.set(a.id, 0);
  const bump = (id: string) => {
    const n = counts.get(id);
    if (n !== undefined) counts.set(id, n + 1);
  };
  for (const list of timelineObjects(project)) for (const o of list) objectRefs(o).forEach(bump);
  for (const a of project.assets) if (a.kind === 'symbol') for (const o of a.objects) objectRefs(o).forEach(bump);
  for (const c of project.audioClips) bump(c.assetId);
  return counts;
}

/** Library items nothing on the timeline reaches, in library order. An item used only inside an
 *  unused symbol is unused too, since deleting that symbol would leave it unused. */
export function unusedLibraryItems(project: Project): string[] {
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const used = new Set<string>();
  const visit = (objects: SceneObject[]) => {
    for (const o of objects) {
      for (const id of objectRefs(o)) {
        if (used.has(id)) continue;
        used.add(id);
        const a = byId.get(id);
        if (a?.kind === 'symbol') visit(a.objects);
      }
    }
  };
  timelineObjects(project).forEach(visit);
  for (const c of project.audioClips) used.add(c.assetId);
  return project.assets.filter((a) => isLibraryAsset(a) && !used.has(a.id)).map((a) => a.id);
}

/** Delete library items. Each must be unused (see `unusedLibraryItems`) once the others go, or
 *  this throws naming the first one in use. Shape and text assets only the deleted symbols held go
 *  with them. */
export function deleteLibraryItems(project: Project, ids: readonly string[]): Project {
  const drop = new Set(ids);
  for (const id of drop) {
    const a = project.assets.find((x) => x.id === id);
    if (!a) throw new Error(`no library item "${id}"`);
    if (!isLibraryAsset(a)) throw new Error(`"${a.name}" is not a library item`);
  }
  const unused = new Set(unusedLibraryItems(project));
  // A symbol reached only through other dropped symbols is fine; anything the timeline reaches is not.
  const inUse = [...drop].find((id) => !unused.has(id));
  if (inUse) {
    const a = project.assets.find((x) => x.id === inUse)!;
    throw new Error(`"${a.name}" is in use (${libraryUseCounts(project).get(inUse)} use${libraryUseCounts(project).get(inUse) === 1 ? '' : 's'})`);
  }
  let assets = project.assets.filter((a) => !drop.has(a.id));
  // Prune per-object assets (shapes, text) nothing references any more.
  const referenced = new Set<string>();
  for (const list of timelineObjects(project)) for (const o of list) referenced.add(o.assetId);
  for (const a of assets) if (a.kind === 'symbol') for (const o of a.objects) referenced.add(o.assetId);
  assets = assets.filter((a) => isLibraryAsset(a) || referenced.has(a.id));
  return { ...project, assets };
}

/** A name not used by another library item: "Name", else "Name 2", "Name 3" … */
export function uniqueLibraryName(project: Project, base: string): string {
  const taken = new Set(project.assets.filter(isLibraryAsset).map((a) => a.name));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Copy a symbol as a new library item ("<name> copy", same folder), with its own copies of the
 *  shapes and text inside so editing one never changes the other. Nested symbols, pictures and
 *  SVGs stay shared. */
export function duplicateSymbol(project: Project, symId: string, opts: { id?: string; name?: string } = {}): { project: Project; id: string } {
  const sym = project.assets.find((a): a is SymbolAsset => a.id === symId && a.kind === 'symbol');
  if (!sym) throw new Error(`no symbol "${symId}"`);
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const copies: Asset[] = [];
  const remap = new Map<string, string>();
  const objects = sym.objects.map((o) => {
    const a = byId.get(o.assetId);
    if (!a || isLibraryAsset(a)) return clone(o);
    let id = remap.get(a.id);
    if (!id) {
      id = newId();
      remap.set(a.id, id);
      copies.push({ ...clone(a), id });
    }
    return { ...clone(o), assetId: id };
  });
  const id = opts.id ?? newId();
  if (byId.has(id)) throw new Error(`id "${id}" is taken`);
  const copy: SymbolAsset = { ...clone(sym), id, name: opts.name?.trim() || uniqueLibraryName(project, `${sym.name} copy`), objects };
  const at = project.assets.indexOf(sym);
  const assets = [...project.assets.slice(0, at + 1), copy, ...project.assets.slice(at + 1), ...copies];
  return { project: { ...project, assets }, id };
}

/** A new empty symbol in the library (Animate's New Symbol). */
export function createEmptySymbol(project: Project, opts: { id?: string; name?: string; folderId?: string; button?: boolean } = {}): { project: Project; id: string } {
  const id = opts.id ?? newId();
  if (project.assets.some((a) => a.id === id)) throw new Error(`id "${id}" is taken`);
  const folderOk = opts.folderId === undefined || (project.libraryFolders ?? []).some((f) => f.id === opts.folderId);
  if (!folderOk) throw new Error(`no library folder "${opts.folderId}"`);
  const sym = createSymbolAsset({
    id,
    name: opts.name?.trim() || uniqueLibraryName(project, 'Symbol'),
    ...(opts.folderId !== undefined ? { folderId: opts.folderId } : {}),
    ...(opts.button ? { button: true } : {}),
  });
  return { project: { ...project, assets: [...project.assets, sym] }, id };
}

/** Keep an object's pivot at the same place in its box when the box is resized by (sx, sy):
 *  pixel anchors scale, fraction anchors already follow. */
export function rescaleAnchor(o: SceneObject, sx: number, sy: number): SceneObject {
  if (o.anchorMode === 'fraction' || (sx === 1 && sy === 1)) return o;
  return { ...o, anchorX: o.anchorX * sx, anchorY: o.anchorY * sy };
}

/** Replace a bitmap's pixels in place (Animate's Update / swap bitmap): every object showing it
 *  shows the new picture. Objects keep their transform; their pivot keeps its place in the box. */
export function replaceBitmap(project: Project, imageId: string, next: Pick<ImageAsset, 'dataUrl' | 'mimeType' | 'width' | 'height'> & { name?: string }): Project {
  const img = project.assets.find((a): a is ImageAsset => a.id === imageId && a.kind === 'image');
  if (!img) throw new Error(`no bitmap "${imageId}"`);
  if (!(next.width > 0) || !(next.height > 0)) throw new Error('a bitmap needs a positive size');
  const sx = next.width / img.width;
  const sy = next.height / img.height;
  const fix = (objects: SceneObject[]) =>
    objects.map((o) => (o.assetId === imageId ? rescaleAnchor(o, sx, sy) : o));
  const replaced: ImageAsset = { ...img, dataUrl: next.dataUrl, mimeType: next.mimeType, width: next.width, height: next.height, ...(next.name?.trim() ? { name: next.name.trim() } : {}) };
  return {
    ...project,
    objects: fix(project.objects),
    ...(project.scenes ? { scenes: project.scenes.map((s) => ({ ...s, objects: fix(s.objects) })) } : {}),
    assets: project.assets.map((a) => (a.id === imageId ? replaced : a.kind === 'symbol' ? { ...a, objects: fix(a.objects) } : a)),
  };
}

/** Bitmap smoothing: false draws enlarged pixels sharp; true (the default) smooths them. */
export function setBitmapSmoothing(project: Project, imageId: string, smoothing: boolean): Project {
  const img = project.assets.find((a): a is ImageAsset => a.id === imageId && a.kind === 'image');
  if (!img) throw new Error(`no bitmap "${imageId}"`);
  if ((img.smoothing !== false) === smoothing) return project;
  const out: ImageAsset = { ...img };
  if (smoothing) delete out.smoothing;
  else out.smoothing = false;
  return { ...project, assets: project.assets.map((a) => (a.id === imageId ? out : a)) };
}
