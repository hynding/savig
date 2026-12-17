import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset } from '@savig/engine';
import { CODE_SNIPPETS, snippetBehaviors } from '@savig/engine';
import { addCodeSnippet, snippetTargets } from './codeSnippets';
import type { Behavior } from '@savig/engine';

const rect = createVectorAsset('rect', { id: 'rect' });
const sym = createSymbolAsset({ id: 'sym', name: 'Walker' });
function state(selectedObjectId: string | null) {
  const project = { ...createProject(), assets: [rect, sym], objects: [createSceneObject('rect', { id: 'btn', name: 'Button' }), createSceneObject('sym', { id: 'inst', name: 'Walker 1' })] };
  const added: Array<[string | null, Omit<Behavior, 'id'>]> = [];
  const vars: Array<[string, unknown]> = [];
  return {
    added, vars,
    s: { history: { present: project } as never, selectedObjectId, addBehavior: (o: string | null, b: Omit<Behavior, 'id'>) => void added.push([o, b]), addVariable: (n: string, v: unknown) => void vars.push([n, v]) },
  };
}

describe('code snippets', () => {
  it('every snippet has a unique id and at least one behavior', () => {
    expect(new Set(CODE_SNIPPETS.map((s) => s.id)).size).toBe(CODE_SNIPPETS.length);
    for (const s of CODE_SNIPPETS) expect(s.behaviors.length).toBeGreaterThan(0);
  });

  it('fills the target and owner into args and guards', () => {
    const drop = CODE_SNIPPETS.find((s) => s.id === 'drop-on-target')!;
    const [b] = snippetBehaviors(drop, 'slot', 'piece');
    expect(b.actions[0]).toEqual({ kind: 'hide', args: { targetId: 'slot' }, if: "hitTest('piece', 'slot')" });
  });

  it('lists top-level targets and marks symbol instances', () => {
    const { s } = state(null);
    expect(snippetTargets(s)).toEqual([{ id: 'btn', name: 'Button', symbol: false }, { id: 'inst', name: 'Walker 1', symbol: true }]);
  });

  it('adds object snippets to the selection and global ones as handlers, declaring variables', () => {
    const play = CODE_SNIPPETS.find((x) => x.id === 'click-clip-play')!;
    const none = state(null);
    expect(addCodeSnippet(none.s as never, play, 'inst')).toBe(false);
    const sel = state('btn');
    expect(addCodeSnippet(sel.s as never, play, 'inst')).toBe(true);
    expect(sel.added).toEqual([['btn', { event: 'click', actions: [{ kind: 'clipPlay', args: { targetId: 'inst' } }] }]]);
    const count = CODE_SNIPPETS.find((x) => x.id === 'every-second')!;
    expect(addCodeSnippet(sel.s as never, count)).toBe(true);
    expect(sel.vars).toEqual([['count', 0]]);
    expect(sel.added.slice(1).map(([o, b]) => [o, b.event])).toEqual([[null, 'sceneStart'], [null, 'timer']]);
  });
});
