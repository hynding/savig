// Find and Replace and the document outline for agents (roadmap 17 slice 8, specs
// 2026-12-15-find-replace-design and 2026-12-15-outline-design). The same engine search and tree
// the editor's panels use; replacements re-measure wrapped text so line breaks stay right.
import { buildOutline, findInProject, outlineText, replaceInProject, type FindHit, type FindQuery, type Outline, type Project } from '@savig/engine';
import { bakeTextBreaks } from './richText';

export type { FindHit, FindQuery, Outline };

/** Every hit of `query` (text, font, color or name) in the document. Throws on a bad query. */
export function findInDocument(project: Project, query: FindQuery): FindHit[] {
  return findInProject(project, query);
}

export interface ReplaceSummary {
  project: Project;
  replaced: number;
  /** Swatch-linked colors left alone (recolor the swatch with updateSwatch instead). */
  skipped: FindHit[];
}

/** Replace `query`'s matches (all, or only the hit ids in `only`). Wrapped texts re-bake their
 *  line breaks. */
export function replaceInDocument(project: Project, query: FindQuery, replacement: string, only?: readonly string[]): ReplaceSummary {
  const r = replaceInProject(project, query, replacement, only);
  return { ...r, project: r.replaced && query.kind !== 'color' && query.kind !== 'name' ? bakeTextBreaks(r.project) : r.project };
}

/** The document tree (scenes, objects, groups, symbol contents). */
export function documentOutline(project: Project, maxNodes?: number): Outline {
  return buildOutline(project, maxNodes);
}

/** The document tree as indented text, one line per object. */
export function documentOutlineText(project: Project, maxNodes?: number): string {
  return outlineText(buildOutline(project, maxNodes));
}
