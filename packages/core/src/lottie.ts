/** Lottie import for agents (roadmap 16, spec 2026-12-14-lottie-import). `openLottie` turns a
 *  Lottie file into a new project; `importLottieInto` adds one to an existing project as a library
 *  symbol plus one placed instance, with ids namespaced so repeated imports never collide. Both
 *  run the same importer as the editor (`@savig/services`). */
import { DEFAULT_TRANSFORM, createSceneObject, newId, type Project } from '@savig/engine';
import { importLottieAsSymbol, importLottieBytes } from '@savig/services';

/** A Lottie (JSON text, parsed JSON as text, or bytes of a .json / .lottie) as a new project. */
export function openLottie(source: Uint8Array | string, opts: { name?: string } = {}): { project: Project; warnings: string[] } {
  return importLottieBytes(source, opts);
}

export interface ImportLottieOpts {
  /** Where the centre of the animation's stage lands (default: the artboard centre). */
  x?: number;
  y?: number;
  /** Symbol and instance name (default: the animation's own name). */
  name?: string;
  /** Id of the placed instance (default: generated). */
  id?: string;
}

/** Add a Lottie to `project` as a symbol and place one instance of it on top. */
export function importLottieInto(
  project: Project,
  source: Uint8Array | string,
  opts: ImportLottieOpts = {},
): { project: Project; symbolId: string; id: string; warnings: string[] } {
  const id = opts.id ?? newId();
  if (project.objects.some((o) => o.id === id)) throw new Error(`savig/core: object id "${id}" is taken`);
  const { symbol, assets, warnings } = importLottieAsSymbol(source, project, opts.name ? { name: opts.name } : {});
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
  const have = new Set(project.assets.map((a) => a.id));
  return {
    project: { ...project, assets: [...project.assets, ...assets.filter((a) => !have.has(a.id)), symbol], objects: [...project.objects, instance] },
    symbolId: symbol.id,
    id,
    warnings,
  };
}
