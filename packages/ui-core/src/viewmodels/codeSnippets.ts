// Code Snippets in the editor (roadmap 20): targets and adding a snippet through the store. The
// catalog itself is the engine's (`CODE_SNIPPETS`), shared with agents.
import type { SceneObject } from '@savig/engine';
import { projectScenes, snippetBehaviors, type CodeSnippet } from '@savig/engine';
import type { EditorState } from '@savig/editor-state';

export interface SnippetTargetOption {
  id: string;
  name: string;
  symbol: boolean;
}

/** Objects a snippet can aim at: the current scene's top-level objects (groups included). */
export function snippetTargets(s: Pick<EditorState, 'history'>): SnippetTargetOption[] {
  const p = s.history.present;
  const assets = new Map(p.assets.map((a) => [a.id, a] as const));
  const out: SnippetTargetOption[] = [];
  const seen = new Set<string>();
  const add = (o: SceneObject) => {
    if (seen.has(o.id) || o.parentId) return;
    seen.add(o.id);
    out.push({ id: o.id, name: o.name, symbol: assets.get(o.assetId)?.kind === 'symbol' });
  };
  for (const sc of projectScenes(p)) sc.objects.forEach(add);
  return out;
}

/** Adds a snippet: on the selected object (object snippets) or as a project handler. Declares
 *  the variables it reads when they are not declared yet. Returns false when it can't be added
 *  (an object snippet with nothing selected, or a missing target). */
export function addCodeSnippet(
  s: Pick<EditorState, 'addBehavior' | 'addVariable' | 'history' | 'selectedObjectId'>,
  snippet: CodeSnippet,
  targetId?: string,
): boolean {
  if (snippet.needsTarget && !targetId) return false;
  const owner = snippet.scope === 'object' ? s.selectedObjectId : null;
  if (snippet.scope === 'object' && !owner) return false;
  const declared = new Set((s.history.present.interactions?.variables ?? []).map((v) => v.name));
  for (const v of snippet.variables ?? []) if (!declared.has(v.name)) s.addVariable(v.name, v.initial);
  for (const b of snippetBehaviors(snippet, targetId, owner)) s.addBehavior(owner, b);
  return true;
}
