/** Photoshop import for agents (roadmap 19, spec 2026-12-16-psd-import). `openPsd` turns a .psd /
 *  .psb into a new project (one bitmap per layer, groups kept); `importPsdInto` adds it to an
 *  existing project as a library symbol plus one placed instance. Both run the same importer as
 *  the editor (`@savig/services`). */
import { DEFAULT_TRANSFORM, createSceneObject, newId, type Project } from '@savig/engine';
import { importPsd, importPsdAsSymbol } from '@savig/services';

export function openPsd(bytes: Uint8Array, opts: { name?: string } = {}): { project: Project; warnings: string[] } {
  return importPsd(bytes, opts);
}

export interface ImportPsdOpts {
  /** Where the centre of the document's canvas lands (default: the artboard centre). */
  x?: number;
  y?: number;
  /** Symbol and instance name (default: the document's name). */
  name?: string;
  /** Id of the placed instance (default: generated). */
  id?: string;
}

/** Add a Photoshop document to `project` as a symbol and place one instance of it on top. */
export function importPsdInto(
  project: Project,
  bytes: Uint8Array,
  opts: ImportPsdOpts = {},
): { project: Project; symbolId: string; id: string; warnings: string[] } {
  const id = opts.id ?? newId();
  if (project.objects.some((o) => o.id === id)) throw new Error(`savig/core: object id "${id}" is taken`);
  const { symbol, assets, warnings } = importPsdAsSymbol(bytes, project, opts.name ? { name: opts.name } : {});
  const cx = symbol.width / 2;
  const cy = symbol.height / 2;
  const tx = opts.x ?? project.meta.width / 2;
  const ty = opts.y ?? project.meta.height / 2;
  const zOrder = project.objects.reduce((m, o) => Math.max(m, o.zOrder), -1) + 1;
  const instance = createSceneObject(symbol.id, {
    id,
    name: symbol.name,
    zOrder,
    anchorX: cx,
    anchorY: cy,
    base: { ...DEFAULT_TRANSFORM, x: tx - cx, y: ty - cy },
  });
  return {
    project: { ...project, assets: [...project.assets, ...assets, symbol], objects: [...project.objects, instance] },
    symbolId: symbol.id,
    id,
    warnings,
  };
}
