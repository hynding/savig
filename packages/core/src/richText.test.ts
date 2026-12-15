import { describe, expect, it } from 'vitest';
import { createProject, type TextAsset } from '@savig/engine';
import { addText } from './build';
import { setTextStyle, setTextField, bakeTextBreaks } from './richText';
import { describeProject } from './describe';
import { validateProject } from './validate';
import { compileShort, decompileProject, type ShortDoc } from './dsl';

const textAsset = (p: ReturnType<typeof createProject>, id = 't'): TextAsset => {
  const o = p.objects.find((x) => x.id === id)!;
  return p.assets.find((a) => a.id === o.assetId) as TextAsset;
};

describe('core rich text (roadmap 17 slice 4)', () => {
  const base = () => addText(createProject(), { id: 't', content: 'The quick brown fox jumps over the lazy dog', x: 10, y: 10, fontSize: 20 }).project;

  it('wraps, aligns and styles a range; bakes breaks', () => {
    let p = setTextStyle(base(), 't', { width: 120, align: 'center', lineHeight: 1.5 });
    p = setTextStyle(p, 't', { start: 4, end: 9, bold: true, fill: '#c00' });
    const a = textAsset(p);
    expect(a.width).toBe(120);
    expect(a.align).toBe('center');
    expect(a.styles).toEqual([{ start: 4, end: 9, bold: true, fill: '#c00' }]);
    expect(a.breaks!.length).toBeGreaterThan(0);
    expect(validateProject(p)).toEqual([]);
    const d = describeProject(p);
    expect(d).toContain('wrap 120 center lh 1.5 1 styled run');
    // null clears
    const q = setTextStyle(p, 't', { width: null, align: null });
    expect(textAsset(q).width).toBeUndefined();
    expect(textAsset(q).breaks).toBeUndefined();
  });

  it('content edits keep styles on their characters', () => {
    let p = setTextStyle(base(), 't', { start: 4, end: 9, italic: true });
    p = setTextStyle(p, 't', { content: 'A quick fox' });
    expect(textAsset(p).content).toBe('A quick fox');
  });

  it('fails loud on bad input', () => {
    expect(() => setTextStyle(base(), 't', { start: 5, end: 2, bold: true })).toThrow(/start\/end/);
    expect(() => setTextStyle(base(), 't', { align: 'justify' })).toThrow(/justify needs a wrap width/);
    expect(() => setTextStyle(base(), 't', { lineHeight: 0 })).toThrow(/lineHeight/);
    expect(() => setTextStyle(base(), 'nope', { bold: true })).toThrow(/no object/);
    expect(() => setTextField(base(), 't', { kind: 'input' } as never)).toThrow(/a field is/);
  });

  it('fields: dynamic + input, describe and validate', () => {
    let p = setTextStyle(base(), 't', { content: 'Score: {score}' });
    p = setTextField(p, 't', { kind: 'dynamic' });
    expect(describeProject(p)).toContain('FIELD dynamic shows {score}');
    p = addText(p, { id: 'n', content: 'Ann', x: 0, y: 50 }).project;
    p = setTextField(p, 'n', { kind: 'input', variable: 'name', maxChars: 12, restrict: 'A-Za-z' });
    expect(describeProject(p)).toContain('FIELD input→name max 12 [A-Za-z]');
    expect(validateProject(p)).toEqual([]);
    p = setTextField(p, 't', null);
    expect(textAsset(p).field).toBeUndefined();
  });

  it('validate warns about fields without placeholders, shared inputs and bare justify', () => {
    let p = setTextField(base(), 't', { kind: 'dynamic' });
    p = addText(p, { id: 'a', content: 'x', x: 0, y: 0 }).project;
    p = addText(p, { id: 'b', content: 'y', x: 0, y: 0 }).project;
    p = setTextField(p, 'a', { kind: 'input', variable: 'v' });
    p = setTextField(p, 'b', { kind: 'input', variable: 'v' });
    const raw = { ...p, assets: p.assets.map((x) => (x.kind === 'text' && x.content === 'x' ? { ...x, align: 'justify' as const } : x)) };
    const codes = validateProject(raw).map((i) => i.code);
    expect(codes).toContain('text-field-no-placeholders');
    expect(codes).toContain('text-field-shared-variable');
    expect(codes).toContain('text-justify-no-width');
    const broken = { ...p, assets: p.assets.map((x) => (x.kind === 'text' && x.content === 'x' ? { ...x, styles: [{ start: 0, end: 9, bold: true }] } : x)) };
    expect(validateProject(broken).map((i) => i.code)).toContain('text-styles-invalid');
  });

  it('bakeTextBreaks re-measures only wrapped texts', () => {
    const p = base();
    expect(bakeTextBreaks(p)).toBe(p);
    const w = setTextStyle(p, 't', { width: 100 });
    const stale = { ...w, assets: w.assets.map((x) => (x.kind === 'text' ? { ...x, breaks: [] } : x)) };
    expect(textAsset(bakeTextBreaks(stale)).breaks).toEqual(textAsset(w).breaks);
  });

  it('DSL round-trips rich text and fields', () => {
    const doc: ShortDoc = {
      objects: [
        { type: 'text', id: 't', content: 'Hello {who}', x: 0, y: 0, width: 200, align: 'right', bold: true, styles: [{ start: 6, end: 11, italic: true }], field: { kind: 'dynamic' } },
      ],
    } as ShortDoc;
    const p = compileShort(doc);
    const a = textAsset(p);
    expect(a.width).toBe(200);
    expect(a.field).toEqual({ kind: 'dynamic' });
    const back = decompileProject(p);
    const t = back.objects!.find((o) => o.id === 't') as unknown as Record<string, unknown>;
    expect(t.align).toBe('right');
    expect(t.styles).toEqual([{ start: 6, end: 11, italic: true }]);
    expect(t.field).toEqual({ kind: 'dynamic' });
    expect(textAsset(compileShort(back)).breaks).toEqual(a.breaks);
  });
});
