// An Animate document into an existing project (roadmap 18 18/18): its main timeline becomes one
// library symbol, like a Lottie import, with ids under a prefix nothing in the project uses yet.
import { createSymbolAsset, type Asset, type Project, type SymbolAsset } from '@savig/engine';
import { FlaImportError } from '../../errors';
import { projectIds } from '../lottie/lottieSymbol';
import { importFla, importXfl, type XflImportResult } from './importXfl';

/** A .fla's bytes, or an XFL folder's files by path. */
export type AnimateSource = Uint8Array | Map<string, Uint8Array>;

export function importAnimate(source: AnimateSource, opts: { name?: string; idPrefix?: string } = {}): XflImportResult {
  return source instanceof Uint8Array ? importFla(source, opts) : importXfl(source, opts);
}

/** "fla-", or "fla2-", "fla3-"… when an id in `ids` already starts with it. */
export function freeFlaPrefix(ids: Set<string>): string {
  for (let n = 1; ; n++) {
    const prefix = n === 1 ? 'fla-' : `fla${n}-`;
    if (![...ids].some((id) => id.startsWith(prefix))) return prefix;
  }
}

/** Import an Animate document as a symbol for `project`. A document with several scenes is
 *  refused: open it as a document instead. */
export function importAnimateAsSymbol(
  source: AnimateSource,
  project: Project,
  opts: { name?: string } = {},
): { symbol: SymbolAsset; assets: Asset[]; warnings: string[] } {
  const ids = projectIds(project);
  const prefix = freeFlaPrefix(ids);
  const { project: imported, warnings } = importAnimate(source, { idPrefix: prefix, ...(opts.name ? { name: opts.name } : {}) });
  if (imported.scenes && imported.scenes.length > 1) {
    throw new FlaImportError(`The Animate document has ${imported.scenes.length} scenes; open it as a document instead.`);
  }
  const symbolId = `${prefix}main`;
  if (ids.has(symbolId)) throw new FlaImportError('Could not find a free id for the imported symbol.');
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
