import { describe, expect, it } from 'vitest';
import { createProject, type TextAsset } from '@savig/engine';
import { addRect, addText } from './build';
import { setTextStyle } from './richText';
import { documentOutline, documentOutlineText, findInDocument, replaceInDocument } from './workflow';

const text = (p: ReturnType<typeof createProject>, id: string) => {
  const o = p.objects.find((x) => x.id === id)!;
  return p.assets.find((a) => a.id === o.assetId) as TextAsset;
};

describe('core find/replace + outline (roadmap 17 slice 8)', () => {
  it('finds and replaces text, re-baking wrapped lines', () => {
    let p = addText(createProject(), { id: 't', content: 'a cat sat on a mat with a cat', x: 0, y: 0, fontSize: 20 }).project;
    p = setTextStyle(p, 't', { width: 120 });
    expect(findInDocument(p, { kind: 'text', find: 'cat' })[0]).toMatchObject({ id: expect.stringMatching(/^text:/), matches: 2, objectId: 't' });
    const r = replaceInDocument(p, { kind: 'text', find: 'cat', wholeWord: true }, 'hippopotamus');
    expect(r.replaced).toBe(1);
    const a = text(r.project, 't');
    expect(a.content).toBe('a hippopotamus sat on a mat with a hippopotamus');
    expect(a.breaks?.length).toBeGreaterThan(0);
  });

  it('recolors and renames; outlines the document', () => {
    let p = addRect(createProject(), { id: 'r', x: 0, y: 0, width: 10, height: 10, style: { fill: '#ff0000' } }).project;
    p = addText(p, { id: 'title', content: 'Hi', x: 0, y: 0 }).project;
    const r = replaceInDocument(p, { kind: 'color', find: '#fe0000', tolerance: 2 }, '#0000ff');
    expect(r.replaced).toBe(1);
    const n = replaceInDocument(r.project, { kind: 'name', find: '^Text \\d+$', regex: true }, 'Heading');
    expect(n.project.objects.find((o) => o.id === 'title')?.name).toBe('Heading');
    expect(documentOutline(n.project).scenes[0].children.map((c) => c.objectId)).toEqual(['title', 'r']);
    expect(documentOutlineText(n.project)).toContain('- Heading (text "Hi") #title');
  });
});
