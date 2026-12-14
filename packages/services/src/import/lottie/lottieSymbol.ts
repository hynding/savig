// Lottie into an existing document (roadmap 16 slice 3, spec 2026-12-14-lottie-import): the
// animation becomes one library symbol whose timeline is the Lottie's, so it can be placed,
// moved, scaled and time-remapped as a unit. Ids are namespaced with a prefix no id in the
// document uses yet, so importing the same file twice never collides.
import { createSymbolAsset, type Asset, type Project, type SceneObject, type SymbolAsset } from '@savig/engine';
import { LottieImportError } from '../../errors';
import { importDotLottie, isDotLottie } from './dotLottie';
import { importLottie, type LottieImportResult } from './importLottie';

/** File names the Lottie importers read. */
export const LOTTIE_FILE_PATTERN = /\.(json|lottie)$/i;

/** Import Lottie JSON text or bytes, or a dotLottie archive, choosing by the content. */
export function importLottieBytes(
  source: Uint8Array | string,
  opts: { name?: string; idPrefix?: string } = {},
): LottieImportResult {
  if (typeof source !== 'string' && isDotLottie(source)) return importDotLottie(source, opts);
  const text = typeof source === 'string' ? source : new TextDecoder().decode(source);
  return importLottie(text, opts);
}

/** Every object and asset id in the project (all scenes and symbols). */
export function projectIds(project: Project): Set<string> {
  const ids = new Set<string>();
  const add = (objects: SceneObject[]) => objects.forEach((o) => ids.add(o.id));
  add(project.objects);
  for (const s of project.scenes ?? []) {
    ids.add(s.id);
    add(s.objects);
  }
  for (const a of project.assets) {
    ids.add(a.id);
    if (a.kind === 'symbol') add(a.objects);
  }
  return ids;
}

/** "lottie-", or "lottie2-", "lottie3-"… when an id in `ids` already starts with it. */
export function freeLottiePrefix(ids: Set<string>): string {
  for (let n = 1; ; n++) {
    const prefix = n === 1 ? 'lottie-' : `lottie${n}-`;
    let used = false;
    for (const id of ids) {
      if (id.startsWith(prefix)) {
        used = true;
        break;
      }
    }
    if (!used) return prefix;
  }
}

export interface LottieSymbolImport {
  /** The animation as a symbol (its stage is the symbol's 0..width × 0..height box). */
  symbol: SymbolAsset;
  /** Assets the symbol's objects use (vector paths, images, text), to add beside it. */
  assets: Asset[];
  warnings: string[];
}

/** Import a Lottie file as a symbol for `project`, with ids that don't collide with its own. */
export function importLottieAsSymbol(
  source: Uint8Array | string,
  project: Project,
  opts: { name?: string } = {},
): LottieSymbolImport {
  const ids = projectIds(project);
  const prefix = freeLottiePrefix(ids);
  const { project: imported, warnings } = importLottieBytes(source, { idPrefix: prefix, ...(opts.name ? { name: opts.name } : {}) });
  const symbolId = `${prefix}symbol`;
  if (ids.has(symbolId)) throw new LottieImportError('Could not find a free id for the imported symbol.');
  const symbol = createSymbolAsset({
    id: symbolId,
    name: imported.meta.name,
    objects: imported.objects,
    width: imported.meta.width,
    height: imported.meta.height,
    duration: imported.meta.duration,
  });
  return { symbol, assets: imported.assets, warnings };
}
