// Code Snippets for agents (roadmap 20 slice 4, spec 2026-12-17-interactive-movie-clips-design):
// add one of the engine's ready-made behaviors by id, the way the editor's Code Snippets dialog
// does. Fails loud like the rest of the builders.
import { CODE_SNIPPETS, clipLabels, codeSnippet, projectScenes, snippetBehaviors, type CodeSnippet, type Project } from '@savig/engine';
import { addBehavior, setVariable } from './build';

/** The snippet catalog as text, one line per snippet (for agents choosing one). */
export function codeSnippetList(): string {
  return CODE_SNIPPETS.map((s: CodeSnippet) => {
    const where = s.scope === 'object' ? 'on objectId' : 'project handler';
    const target = s.needsTarget === 'symbol' ? ', targetId = a symbol instance' : s.needsTarget ? ', targetId = any object' : '';
    return `${s.id} [${s.category}] ${s.title}: ${s.description} (${where}${target})`;
  }).join('\n');
}

/** Add a snippet's behaviors: object snippets go on `objectId`, global ones become project
 *  handlers. `targetId` is required when the snippet aims at another object. Variables the snippet
 *  reads are declared when missing. */
export function addCodeSnippet(
  project: Project,
  snippetId: string,
  opts: { objectId?: string; targetId?: string } = {},
): { project: Project; ids: string[] } {
  const snippet = codeSnippet(snippetId);
  if (!snippet) throw new Error(`savig/core: no code snippet "${snippetId}" (one of: ${CODE_SNIPPETS.map((s) => s.id).join(', ')})`);
  if (snippet.scope === 'object' && !opts.objectId) throw new Error(`savig/core: snippet "${snippetId}" goes on an object; pass objectId`);
  const owner = snippet.scope === 'object' ? opts.objectId! : null;
  if (snippet.needsTarget) {
    if (!opts.targetId) throw new Error(`savig/core: snippet "${snippetId}" needs a targetId`);
    const target = projectScenes(project).flatMap((s) => s.objects).find((o) => o.id === opts.targetId);
    if (!target) throw new Error(`savig/core: no top-level object with id "${opts.targetId}"`);
    if (snippet.needsTarget === 'symbol' && project.assets.find((a) => a.id === target.assetId)?.kind !== 'symbol') {
      throw new Error(`savig/core: snippet "${snippetId}" needs a symbol instance; "${opts.targetId}" is not one`);
    }
  }
  let next = project;
  const declared = new Set((project.interactions?.variables ?? []).map((v) => v.name));
  for (const v of snippet.variables ?? []) if (!declared.has(v.name)) next = setVariable(next, v.name, v.initial);
  const ids: string[] = [];
  for (const b of snippetBehaviors(snippet, opts.targetId, owner)) {
    const r = addBehavior(next, owner, b);
    next = r.project;
    ids.push(r.id);
  }
  return { project: next, ids };
}

/** A symbol's frame labels in time order (clipGoto's `label`). */
export function symbolFrameLabels(project: Project, symbolId: string): string[] {
  const sym = project.assets.find((a) => a.id === symbolId);
  if (!sym || sym.kind !== 'symbol') throw new Error(`savig/core: no symbol with id "${symbolId}"`);
  return clipLabels(sym);
}
