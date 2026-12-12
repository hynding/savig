import { FORMAT_VERSION, SAVIG_VERSION } from '@savig/engine';
import type { EditorState } from '@savig/editor-state';

export interface AboutVM {
  /** "Savig 1.0.0". */
  app: string;
  /** "File format 13.0.0": what this build writes. */
  format: string;
  /** The open document's file, or null for a document that has never been opened or saved. */
  document: string | null;
}

/** Help > About (spec 2026-12-12-semver-versioning): the app and file format versions, and what
 *  the open document's file was in when opened or last saved. */
export function aboutVM(s: Pick<EditorState, 'documentFile'>): AboutVM {
  const f = s.documentFile;
  let document: string | null = null;
  if (f) {
    const parts = [f.format ? `format ${f.format}` : 'format unknown'];
    if (f.savedWith) parts.push(`saved by Savig ${f.savedWith}`);
    else if (f.format && Number(f.format.split('.')[0]) < 13) parts.push('saved before Savig 1.0');
    document = `${f.name}: ${parts.join(', ')}`;
    if (f.upgradedFrom) document += `. Upgraded to ${FORMAT_VERSION} on open; not saved yet.`;
  }
  return { app: `Savig ${SAVIG_VERSION}`, format: `File format ${FORMAT_VERSION}`, document };
}
