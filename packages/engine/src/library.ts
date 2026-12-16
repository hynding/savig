// Library management (roadmap 17, spec 2026-12-15-library-management): use counts for every library
// item, unused items (not reachable from the timeline), deleting them, duplicating and creating
// symbols, replacing a bitmap's pixels and bitmap smoothing. Pure Project -> Project operations
// shared by the editor store and @savig/core.
import { bitmapFillRefs } from './bitmapFill';
import { createSymbolAsset, newId } from './project';
import { scriptSoundIds } from './soundSync';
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

/** Assets an object reads: its own asset, the picture its shape fills with and the data tables
 *  its drivers read. */
function objectRefs(o: SceneObject, byId?: ReadonlyMap<string, Asset>): string[] {
  const refs = o.assetId ? [o.assetId] : [];
  if (byId && o.assetId) refs.push(...bitmapFillRefs(byId.get(o.assetId)));
  for (const d of Object.values(o.drivers ?? {})) if (d?.source.kind === 'data') refs.push(d.source.assetId);
  return refs;
}

/** How many times each library item is used: objects placing it (on the timeline or inside any
 *  symbol), audio clips playing it and drivers reading it. Every library item has an entry. */
export function libraryUseCounts(project: Project): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of project.assets) if (isLibraryAsset(a)) counts.set(a.id, 0);
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const bump = (id: string) => {
    const n = counts.get(id);
    if (n !== undefined) counts.set(id, n + 1);
  };
  for (const list of timelineObjects(project)) for (const o of list) objectRefs(o, byId).forEach(bump);
  for (const a of project.assets) if (a.kind === 'symbol') for (const o of a.objects) objectRefs(o, byId).forEach(bump);
  for (const c of project.audioClips) bump(c.assetId);
  for (const a of project.assets) {
    if (a.kind !== 'symbol') continue;
    for (const c of a.audioClips ?? []) bump(c.assetId);
    for (const id of Object.values(a.buttonSounds ?? {})) if (id) bump(id);
  }
  for (const id of scriptSoundIds(project)) bump(id);
  return counts;
}

/** Library items nothing on the timeline reaches, in library order. An item used only inside an
 *  unused symbol is unused too, since deleting that symbol would leave it unused. */
export function unusedLibraryItems(project: Project): string[] {
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const used = new Set<string>();
  const visit = (objects: SceneObject[]) => {
    for (const o of objects) {
      for (const id of objectRefs(o, byId)) {
        if (used.has(id)) continue;
        used.add(id);
        const a = byId.get(id);
        if (a?.kind === 'symbol') {
          for (const c of a.audioClips ?? []) used.add(c.assetId);
          for (const id of Object.values(a.buttonSounds ?? {})) if (id) used.add(id);
          visit(a.objects);
        }
      }
    }
  };
  timelineObjects(project).forEach(visit);
  for (const c of project.audioClips) used.add(c.assetId);
  for (const id of scriptSoundIds(project)) used.add(id);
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
  return pruneOrphans({ ...project, assets: project.assets.filter((a) => !drop.has(a.id)) });
}

/** Drop per-object assets (shapes, text) nothing references any more. */
function pruneOrphans(project: Project): Project {
  const referenced = new Set<string>();
  for (const list of timelineObjects(project)) for (const o of list) referenced.add(o.assetId);
  for (const a of project.assets) if (a.kind === 'symbol') for (const o of a.objects) referenced.add(o.assetId);
  return { ...project, assets: project.assets.filter((a) => isLibraryAsset(a) || referenced.has(a.id)) };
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

// --- Libraries across documents (roadmap 17, 16/17): an external .savig's library and My Library ---

/** Everything `ids` need from `project`: the items, and for symbols the shapes, text, pictures,
 *  SVGs, nested symbols and data tables inside them, in the project's asset order. */
export function libraryClosure(project: Project, ids: readonly string[]): string[] {
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const need = new Set<string>();
  const add = (id: string) => {
    if (need.has(id)) return;
    const a = byId.get(id);
    if (!a) return;
    need.add(id);
    bitmapFillRefs(a).forEach(add);
    if (a.kind === 'symbol') {
      for (const o of a.objects) objectRefs(o).forEach(add);
      for (const c of a.audioClips ?? []) add(c.assetId);
      for (const id of Object.values(a.buttonSounds ?? {})) if (id) add(id);
    }
  };
  ids.forEach(add);
  return project.assets.filter((a) => need.has(a.id)).map((a) => a.id);
}

const sameAsset = (a: Asset, b: Asset) => {
  const strip = (x: Asset) => {
    const rest = { ...x } as Asset & { folderId?: string };
    delete rest.folderId;
    return JSON.stringify(rest);
  };
  return strip(a) === strip(b);
};

export interface LibraryImport {
  project: Project;
  /** Source asset id -> its id in the target (equal when kept or reused). */
  idMap: Map<string, string>;
  /** The target ids of the items asked for. */
  imported: string[];
  /** Source ids whose identical copy was already in the target (nothing copied). */
  reused: string[];
}

/** Copy library items (and what they need) from `source` into `target`. An asset already in the
 *  target with the same id and content is reused; a clashing id gets a new one; clashing item
 *  names get " 2", " 3" …. The asked-for items land in `folderId` (default the root); what they
 *  pull in lands at the root. The caller copies binaries (sounds) along `idMap`. */
export function importLibraryItems(target: Project, source: Project, ids: readonly string[], opts: { folderId?: string } = {}): LibraryImport {
  for (const id of ids) {
    const a = source.assets.find((x) => x.id === id);
    if (!a) throw new Error(`no library item "${id}" in the source`);
    if (!isLibraryAsset(a)) throw new Error(`"${a.name}" is not a library item`);
  }
  if (opts.folderId !== undefined && !(target.libraryFolders ?? []).some((f) => f.id === opts.folderId)) {
    throw new Error(`no library folder "${opts.folderId}"`);
  }
  const closure = libraryClosure(source, ids);
  const srcById = new Map(source.assets.map((a) => [a.id, a] as const));
  const tgtById = new Map(target.assets.map((a) => [a.id, a] as const));
  const idMap = new Map<string, string>();
  const reused: string[] = [];
  const toCopy: Asset[] = [];
  for (const id of closure) {
    const a = srcById.get(id)!;
    const existing = tgtById.get(id);
    if (existing && sameAsset(existing, a)) {
      idMap.set(id, id);
      reused.push(id);
      continue;
    }
    idMap.set(id, existing ? newId() : id);
    toCopy.push(a);
  }
  const asked = new Set(ids);
  let next: Project = target;
  const added: Asset[] = [];
  for (const a of toCopy) {
    const copy = clone(a) as Asset & { folderId?: string };
    copy.id = idMap.get(a.id)!;
    delete copy.folderId;
    if (asked.has(a.id) && opts.folderId !== undefined) copy.folderId = opts.folderId;
    if (copy.kind === 'vector' && copy.style.fillBitmap) {
      copy.style.fillBitmap = { ...copy.style.fillBitmap, imageId: idMap.get(copy.style.fillBitmap.imageId) ?? copy.style.fillBitmap.imageId };
    }
    if (isLibraryAsset(copy)) copy.name = uniqueLibraryName({ ...next, assets: [...next.assets, ...added] }, copy.name);
    if (copy.kind === 'symbol') {
      copy.objects = copy.objects.map((o) => {
        const out = { ...o, assetId: idMap.get(o.assetId) ?? o.assetId };
        if (o.drivers) {
          out.drivers = Object.fromEntries(
            Object.entries(o.drivers).map(([k, d]) => [k, d && d.source.kind === 'data' ? { ...d, source: { ...d.source, assetId: idMap.get(d.source.assetId) ?? d.source.assetId } } : d]),
          );
        }
        return out;
      });
    }
    added.push(copy);
  }
  next = { ...target, assets: [...target.assets, ...added] };
  return { project: next, idMap, imported: ids.map((id) => idMap.get(id)!), reused };
}

/** Remove items from a library that holds no timeline (My Library): refuses an item another item
 *  uses; shapes and text only removed symbols held go too. */
export function removeLibraryItems(project: Project, ids: readonly string[]): Project {
  const counts = libraryUseCounts(project);
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const drop = new Set(ids);
  // Uses from items also being removed don't count.
  const keptUses = new Map(counts);
  for (const id of drop) {
    const a = project.assets.find((x) => x.id === id);
    if (a?.kind === 'symbol') for (const o of a.objects) for (const r of objectRefs(o, byId)) if (keptUses.has(r)) keptUses.set(r, keptUses.get(r)! - 1);
  }
  const busy = ids.find((id) => (keptUses.get(id) ?? 0) > 0);
  if (busy) throw new Error(`"${project.assets.find((a) => a.id === busy)?.name ?? busy}" is used by another item`);
  for (const id of drop) {
    const a = project.assets.find((x) => x.id === id);
    if (!a || !isLibraryAsset(a)) throw new Error(`no library item "${id}"`);
  }
  return pruneOrphans({ ...project, assets: project.assets.filter((a) => !drop.has(a.id)) });
}
