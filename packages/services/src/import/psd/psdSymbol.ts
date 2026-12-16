// A Photoshop document into an existing project (roadmap 19, 16/17): its layers become one
// library symbol, like a Lottie or Animate import, with ids under a prefix nothing uses yet.
import { createSymbolAsset, type Asset, type Project, type SymbolAsset } from '@savig/engine';
import { PsdImportError } from '../../errors';
import { projectIds } from '../lottie/lottieSymbol';
import { importPsd } from './importPsd';

/** "psd-", or "psd2-", "psd3-"… when an id in `ids` already starts with it. */
export function freePsdPrefix(ids: Set<string>): string {
  for (let n = 1; ; n++) {
    const prefix = n === 1 ? 'psd-' : `psd${n}-`;
    if (![...ids].some((id) => id.startsWith(prefix))) return prefix;
  }
}

/** Import a Photoshop document as a (still) symbol for `project`. */
export function importPsdAsSymbol(
  bytes: Uint8Array,
  project: Project,
  opts: { name?: string } = {},
): { symbol: SymbolAsset; assets: Asset[]; warnings: string[] } {
  const ids = projectIds(project);
  const prefix = freePsdPrefix(ids);
  const { project: imported, warnings } = importPsd(bytes, { idPrefix: prefix, ...(opts.name ? { name: opts.name } : {}) });
  const symbolId = `${prefix}main`;
  if (ids.has(symbolId)) throw new PsdImportError('Could not find a free id for the imported symbol.');
  const symbol = createSymbolAsset({
    id: symbolId,
    name: imported.meta.name,
    objects: imported.objects,
    width: imported.meta.width,
    height: imported.meta.height,
    duration: 0,
  });
  return { symbol, assets: imported.assets, warnings };
}
