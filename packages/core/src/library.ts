// Library management for agents (roadmap 17, spec 2026-12-15-library-management): list items with
// their use counts, delete unused ones, duplicate / create symbols, replace / swap bitmaps and
// bitmap smoothing, and import items from another document. Fail loud.
import {
  createEmptySymbol,
  deleteLibraryItems,
  duplicateSymbol as duplicateSymbolOp,
  importLibraryItems,
  isLibraryAsset,
  libraryUseCounts,
  naturalCompare,
  replaceBitmap as replaceBitmapOp,
  rescaleAnchor,
  setBitmapSmoothing as setBitmapSmoothingOp,
  unusedLibraryItems,
  type LibraryImport,
  type LibraryKind,
} from '@savig/engine';
import type { Project, SceneObject } from '@savig/engine';
import { imageAssetFrom } from './images';

export interface LibraryItemInfo {
  id: string;
  name: string;
  kind: LibraryKind;
  /** Objects (anywhere, inside symbols too), audio clips and drivers using it. */
  uses: number;
  /** Nothing on the timeline reaches it. */
  unused: boolean;
  /** Folder path ("Props / Trees"), when filed. */
  folder?: string;
  /** Bitmaps: false when smoothing is off. */
  smoothing?: false;
}

export interface ListLibraryOpts {
  /** Case-insensitive part of the name. */
  query?: string;
  kind?: LibraryKind;
  unusedOnly?: boolean;
  sort?: 'order' | 'name' | 'kind' | 'uses';
}

const fail = (m: string): never => {
  throw new Error(`savig/core: ${m}`);
};
const wrap = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (e) {
    const m = (e as Error).message;
    throw new Error(m.startsWith('savig/core: ') ? m : `savig/core: ${m}`);
  }
};

/** The library's items with their use counts. */
export function listLibrary(project: Project, opts: ListLibraryOpts = {}): LibraryItemInfo[] {
  const uses = libraryUseCounts(project);
  const unused = new Set(unusedLibraryItems(project));
  const folders = new Map((project.libraryFolders ?? []).map((f) => [f.id, f] as const));
  const pathOf = (id: string | undefined) => {
    const parts: string[] = [];
    const seen = new Set<string>();
    for (let f = id ? folders.get(id) : undefined; f && !seen.has(f.id); f = f.parentId ? folders.get(f.parentId) : undefined) {
      seen.add(f.id);
      parts.unshift(f.name);
    }
    return parts.join(' / ');
  };
  const q = opts.query?.trim().toLowerCase();
  const rows = project.assets.filter(isLibraryAsset).map((a, order) => {
    const folder = pathOf((a as { folderId?: string }).folderId);
    const row: LibraryItemInfo & { order: number } = {
      id: a.id,
      name: a.name,
      kind: a.kind as LibraryKind,
      uses: uses.get(a.id) ?? 0,
      unused: unused.has(a.id),
      ...(folder ? { folder } : {}),
      ...(a.kind === 'image' && a.smoothing === false ? { smoothing: false as const } : {}),
      order,
    };
    return row;
  });
  const sort = opts.sort ?? 'order';
  return rows
    .filter((r) => (!q || r.name.toLowerCase().includes(q)) && (!opts.kind || r.kind === opts.kind) && (!opts.unusedOnly || r.unused))
    .sort((a, b) =>
      sort === 'name' ? naturalCompare(a.name, b.name) || a.order - b.order
      : sort === 'kind' ? a.kind.localeCompare(b.kind) || naturalCompare(a.name, b.name)
      : sort === 'uses' ? b.uses - a.uses || naturalCompare(a.name, b.name)
      : a.order - b.order)
    .map((r) => {
      const out: LibraryItemInfo & { order?: number } = { ...r };
      delete out.order;
      return out;
    });
}

/** Delete every library item nothing on the timeline reaches (or just `ids`, which must be
 *  unused). Returns what went. */
export function deleteUnusedItems(project: Project, ids?: string[]): { project: Project; deleted: Array<{ id: string; name: string }> } {
  const targets = ids ?? unusedLibraryItems(project);
  const deleted = targets.map((id) => ({ id, name: project.assets.find((a) => a.id === id)?.name ?? id }));
  if (targets.length === 0) return { project, deleted };
  return { project: wrap(() => deleteLibraryItems(project, targets)), deleted };
}

/** Copy a symbol ("<name> copy", same folder, its own shapes). */
export function duplicateSymbol(project: Project, symbolId: string, opts: { id?: string; name?: string } = {}): { project: Project; id: string } {
  return wrap(() => duplicateSymbolOp(project, symbolId, opts));
}

/** A new empty symbol in the library ("Symbol", "Symbol 2" …). */
export function newSymbol(project: Project, opts: { id?: string; name?: string; folderId?: string; button?: boolean } = {}): { project: Project; id: string } {
  return wrap(() => createEmptySymbol(project, opts));
}

/** New pixels for a bitmap (a data URL or file bytes); every use updates. */
export function replaceBitmap(project: Project, imageId: string, src: string | Uint8Array): Project {
  const img = project.assets.find((a) => a.id === imageId);
  if (!img || img.kind !== 'image') fail(`no bitmap "${imageId}" in the library`);
  const next = imageAssetFrom(src, imageId, img!.name);
  return wrap(() => replaceBitmapOp(project, imageId, next));
}

export function setBitmapSmoothing(project: Project, imageId: string, smoothing: boolean): Project {
  return wrap(() => setBitmapSmoothingOp(project, imageId, smoothing));
}

/** Point bitmap objects at another library bitmap, keeping their transform and pivot. Root or a
 *  scene's objects (use withScene / withSymbol for others). */
export function swapBitmap(project: Project, objectIds: string[], imageId: string): Project {
  const target = project.assets.find((a) => a.id === imageId);
  if (!target || target.kind !== 'image') fail(`no bitmap "${imageId}" in the library`);
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const want = new Set(objectIds);
  for (const id of objectIds) {
    const o = project.objects.find((x) => x.id === id);
    if (!o) fail(`no object "${id}"`);
    if (byId.get(o!.assetId)?.kind !== 'image') fail(`"${id}" is not a bitmap object`);
  }
  const swap = (o: SceneObject): SceneObject => {
    if (!want.has(o.id)) return o;
    const cur = byId.get(o.assetId) as { width: number; height: number };
    const img = target as { width: number; height: number };
    return rescaleAnchor({ ...o, assetId: imageId }, img.width / cur.width, img.height / cur.height);
  };
  return { ...project, objects: project.objects.map(swap) };
}

/** Copy items (and what they need) from another document's library. Sound bytes travel along
 *  `idMap` (the caller merges binaries). */
export function importLibraryFrom(target: Project, source: Project, ids: string[], opts: { folderId?: string } = {}): LibraryImport {
  return wrap(() => importLibraryItems(target, source, ids, opts));
}
