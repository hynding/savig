import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { addRect } from './build';
import { createSymbol } from './groups';
import { addCodeSnippet, codeSnippetList, symbolFrameLabels } from './snippets';
import { describeProject } from './describe';
import { validateProject } from './validate';

function project() {
  let p = addRect(createProject(), { x: 0, y: 0, width: 10, height: 10, id: 'btn' }).project;
  p = addRect(p, { x: 50, y: 0, width: 10, height: 10, id: 'r' }).project;
  return createSymbol(p, ['r'], { symbolId: 'sym', instanceId: 'inst' }).project;
}

describe('code snippets for agents (roadmap 20)', () => {
  it('lists every snippet with where it goes', () => {
    const list = codeSnippetList();
    expect(list).toContain('drag [Drag and drop] Drag and drop');
    expect(list).toContain('(on objectId, targetId = a symbol instance)');
  });

  it('adds object and global snippets, declaring variables, and the result validates clean', () => {
    let p = project();
    p = addCodeSnippet(p, 'click-spin', { objectId: 'btn', targetId: 'inst' }).project;
    const r = addCodeSnippet(p, 'every-second');
    expect(r.ids).toHaveLength(2);
    p = r.project;
    expect(p.interactions?.variables?.map((v) => v.name)).toEqual(['turn', 'count']);
    expect(p.interactions?.handlers?.map((h) => h.event)).toEqual(['sceneStart', 'timer']);
    expect(validateProject(p).filter((i) => i.severity === 'error')).toEqual([]);
    expect(describeProject(p)).toContain('click → 2 action(s): setVar(turn), setRotation(inst)');
  });

  it('fails loud on a missing snippet, owner or target', () => {
    const p = project();
    expect(() => addCodeSnippet(p, 'nope')).toThrow(/no code snippet/);
    expect(() => addCodeSnippet(p, 'drag')).toThrow(/pass objectId/);
    expect(() => addCodeSnippet(p, 'click-clip-play', { objectId: 'btn' })).toThrow(/needs a targetId/);
    expect(() => addCodeSnippet(p, 'click-clip-play', { objectId: 'btn', targetId: 'btn' })).toThrow(/symbol instance/);
  });

  it('reads a symbol’s frame labels', () => {
    const p = project();
    expect(symbolFrameLabels(p, 'sym')).toEqual([]);
    expect(() => symbolFrameLabels(p, 'btn')).toThrow(/no symbol/);
  });
});
