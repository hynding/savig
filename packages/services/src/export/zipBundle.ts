import { strToU8, zipSync } from 'fflate';
import type { ExportFiles } from './buildBundle';

export function zipBundle(files: ExportFiles): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    'index.html': strToU8(files['index.html']),
    'savig-runtime.js': strToU8(files['savig-runtime.js']),
  };
  // Publish setting `separateFiles` (roadmap 17): the data files go beside index.html.
  if (files['savig-project.json'] !== undefined) entries['savig-project.json'] = strToU8(files['savig-project.json']);
  if (files['savig-audio.json'] !== undefined) entries['savig-audio.json'] = strToU8(files['savig-audio.json']);
  return zipSync(entries);
}
