/** Adobe Animate import for agents (roadmap 18, spec 2026-12-16-fla-import). `openAnimate` turns
 *  a .fla (bytes) or an XFL folder (its files by path) into a new project; `importAnimateInto`
 *  adds the document's main timeline to an existing project as a library symbol plus one placed
 *  instance. Both run the same importer as the editor (`@savig/services`). */
import { DEFAULT_TRANSFORM, createSceneObject, newId, type Project } from '@savig/engine';
import { importAnimate, importAnimateAsSymbol, type AnimateSource } from '@savig/services';

export type { AnimateSource };

export function openAnimate(source: AnimateSource, opts: { name?: string } = {}): { project: Project; warnings: string[] } {
  return importAnimate(source, opts);
}

export interface ImportAnimateOpts {
  /** Where the centre of the document's stage lands (default: the artboard centre). */
  x?: number;
  y?: number;
  /** Symbol and instance name (default: the document's name). */
  name?: string;
  /** Id of the placed instance (default: generated). */
  id?: string;
}

/** Add an Animate document to `project` as a symbol and place one instance of it on top. */
export function importAnimateInto(
  project: Project,
  source: AnimateSource,
  opts: ImportAnimateOpts = {},
): { project: Project; symbolId: string; id: string; warnings: string[] } {
  const id = opts.id ?? newId();
  if (project.objects.some((o) => o.id === id)) throw new Error(`savig/core: object id "${id}" is taken`);
  const { symbol, assets, warnings } = importAnimateAsSymbol(source, project, opts.name ? { name: opts.name } : {});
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
    // Animate loops a document's timeline; so does the placed symbol.
    ...(symbol.duration > 0 ? { symbolTime: { startOffset: 0, loop: true, speed: 1 } } : {}),
  });
  const have = new Set(project.assets.map((a) => a.id));
  return {
    project: { ...project, assets: [...project.assets, ...assets.filter((a) => !have.has(a.id)), symbol], objects: [...project.objects, instance] },
    symbolId: symbol.id,
    id,
    warnings,
  };
}
