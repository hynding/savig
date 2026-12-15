import { describe, expect, it } from 'vitest';
import {
  computeTextBreaks,
  estimateRunWidth,
  isRichText,
  layoutText,
  richTextBox,
  richTextElement,
  richTextInnerMarkup,
  textPieceAttrs,
  textPieces,
  textStylesPerChar,
  validTextBreaks,
} from './richText';
import { sampleTextAnimator } from './textAnimator';
import type { TextAsset } from './types';

const text = (over: Partial<TextAsset> = {}): TextAsset => ({ id: 't', kind: 'text', name: 'T', content: 'Hello', fontSize: 10, fill: '#000', ...over });

describe('isRichText', () => {
  it('is false for a plain one-line text', () => {
    expect(isRichText(text())).toBe(false);
    expect(isRichText(text({ styles: [] }))).toBe(false);
  });
  it('is true for any rich field or a newline', () => {
    expect(isRichText(text({ width: 100 }))).toBe(true);
    expect(isRichText(text({ bold: true }))).toBe(true);
    expect(isRichText(text({ content: 'a\nb' }))).toBe(true);
    expect(isRichText(text({ styles: [{ start: 0, end: 1, bold: true }] }))).toBe(true);
  });
});

describe('textStylesPerChar', () => {
  it('applies ranges over code points, later ranges winning', () => {
    const per = textStylesPerChar(text({ content: 'a😀bc', styles: [{ start: 1, end: 3, bold: true }, { start: 2, end: 4, fill: '#f00', bold: false }] }));
    expect(per.map((s) => s.bold)).toEqual([false, true, false, false]);
    expect(per.map((s) => s.fill)).toEqual(['#000', '#000', '#f00', '#f00']);
  });
});

describe('computeTextBreaks', () => {
  // Estimate: 6 px per character at size 10.
  it('wraps greedily at word starts', () => {
    // "aaa bbb ccc": words 18 px wide; width 50 fits "aaa bbb" (42) but not "aaa bbb ccc" (66).
    expect(computeTextBreaks(text({ content: 'aaa bbb ccc', width: 50 }))).toEqual([8]);
    expect(computeTextBreaks(text({ content: 'aaa bbb ccc', width: 30 }))).toEqual([4, 8]);
  });
  it('restarts at every paragraph and breaks long words between characters', () => {
    expect(computeTextBreaks(text({ content: 'aaaaaaaaaa\nbb', width: 30 }))).toEqual([5]);
  });
  it('is empty without a width', () => {
    expect(computeTextBreaks(text({ content: 'aaa bbb ccc' }))).toEqual([]);
  });
  it('uses the measure it is given', () => {
    const wide = (t: string, s: { fontSize: number }) => Array.from(t).length * s.fontSize;
    expect(computeTextBreaks(text({ content: 'aaa bbb', width: 50 }), wide as typeof estimateRunWidth)).toEqual([4]);
  });
  it('validTextBreaks checks order and range', () => {
    expect(validTextBreaks([2, 5], 8)).toBe(true);
    expect(validTextBreaks([5, 2], 8)).toBe(false);
    expect(validTextBreaks([0], 8)).toBe(false);
    expect(validTextBreaks([8], 8)).toBe(false);
    expect(validTextBreaks([1.5], 8)).toBe(false);
  });
});

describe('layoutText', () => {
  it('stacks paragraphs with line height and paragraph spacing', () => {
    const l = layoutText(text({ content: 'ab\ncd', lineHeight: 1.5, paragraphSpacing: 4 }));
    expect(l.lines.map((x) => [x.start, x.end, x.top])).toEqual([
      [0, 2, 0],
      [3, 5, 19],
    ]);
    expect(l.height).toBe(30 + 4);
    expect(l.lines[0].baseline).toBeCloseTo(2.5 + 8);
  });
  it('uses baked breaks when they are valid and drops trailing spaces', () => {
    const l = layoutText(text({ content: 'aaa bbb ccc', width: 1000, breaks: [4] }));
    expect(l.lines.map((x) => [x.start, x.end])).toEqual([
      [0, 3],
      [4, 11],
    ]);
  });
  it('aligns lines in the wrap box', () => {
    expect(layoutText(text({ width: 100, align: 'center' })).lines[0].x).toBe(50);
    expect(layoutText(text({ width: 100, align: 'right' })).lines[0].x).toBe(100);
    expect(layoutText(text({ content: 'a\nb', textAnchor: 'middle' })).anchor).toBe('middle');
  });
  it('justifies every line but a paragraph’s last', () => {
    const l = layoutText(text({ content: 'aaa bbb ccc', width: 50, align: 'justify' }));
    expect(l.lines.map((x) => x.justify)).toEqual([true, false]);
  });
  it('sizes a line by its largest character', () => {
    const l = layoutText(text({ content: 'ab', lineHeight: 1, styles: [{ start: 1, end: 2, fontSize: 30 }] }));
    expect(l.lines[0].size).toBe(30);
    expect(l.height).toBe(30);
  });
});

describe('richTextBox', () => {
  it('is the wrap box with a width, else the widest line', () => {
    expect(richTextBox(text({ content: 'ab\ncd', width: 80, lineHeight: 1 }))).toEqual({ x: 0, y: 0, width: 80, height: 20 });
    expect(richTextBox(text({ content: 'ab\ncdef', lineHeight: 1, textAnchor: 'end' }))).toEqual({ x: -24, y: 0, width: 24, height: 20 });
  });
});

describe('markup', () => {
  it('writes one positioned tspan per line and styled runs inside', () => {
    const m = richTextInnerMarkup(text({ content: 'ab\nc<', lineHeight: 1, styles: [{ start: 1, end: 2, bold: true, fill: '#f00' }] }));
    expect(m).toBe('<tspan x="0" y="8">a<tspan font-weight="bold" fill="#f00">b</tspan></tspan><tspan x="0" y="18">c&lt;</tspan>');
  });
  it('puts block style on the <text> and justifies with word-spacing', () => {
    const el = richTextElement(text({ content: 'aa bb cc', width: 40, align: 'justify', bold: true, underline: true }), undefined, 0);
    expect(el).toContain('font-weight="bold"');
    expect(el).toContain('text-decoration="underline"');
    expect(el).toMatch(/<tspan x="0" y="[\d.]+" word-spacing="[\d.]+">aa bb<\/tspan>/);
  });
  it('splits an animator’s units into per-line pieces whose offsets restart on each line', () => {
    const a = text({ content: 'ab\ncd' });
    const anim = { by: 'char' as const, start: 0, stagger: 0, duration: 1, from: { dx: 10 } };
    const pieces = textPieces(a, 'char');
    expect(pieces.map((p) => [p.line, p.unit])).toEqual([
      [0, 0],
      [0, 1],
      [1, 3],
      [1, 4],
    ]);
    const attrs = textPieceAttrs(pieces, sampleTextAnimator(anim, a.content, 0));
    expect(attrs.map((x) => x.dx)).toEqual(['10', '0', '10', '0']);
    const el = richTextElement(a, anim, 0);
    expect(el.match(/data-savig-unit/g)).toHaveLength(4);
  });
});

describe('editing helpers', () => {
  it('applyTextStyle on a range adds a minimal range; on the whole text changes the block', async () => {
    const { applyTextStyle } = await import('./richText');
    let a = applyTextStyle(text({ content: 'Hello world' }), 0, 5, { bold: true });
    expect(a.styles).toEqual([{ start: 0, end: 5, bold: true }]);
    a = applyTextStyle(a, 3, 8, { bold: true });
    expect(a.styles).toEqual([{ start: 0, end: 8, bold: true }]);
    a = applyTextStyle(a, 0, 11, { bold: false });
    expect(a.styles).toBeUndefined();
    expect('bold' in a).toBe(false); // block default stays absent: a plain text again
    expect(isRichText(a)).toBe(false);
    a = applyTextStyle(a, 0, 0, { fill: '#f00' });
    expect(a.fill).toBe('#f00');
  });
  it('remapTextStyles follows inserts and deletes; typed text takes the style before it', async () => {
    const { setTextContent } = await import('./richText');
    const a = text({ content: 'Hello world', styles: [{ start: 6, end: 11, bold: true }] });
    expect(setTextContent(a, 'Hi world').styles).toEqual([{ start: 3, end: 8, bold: true }]);
    expect(setTextContent(a, 'Hello worlds').styles).toEqual([{ start: 6, end: 12, bold: true }]);
    expect(setTextContent(a, 'Hello ').styles).toBeUndefined();
    expect(setTextContent(a, 'Hello big world').styles).toEqual([{ start: 10, end: 15, bold: true }]);
  });
  it('codePointOffset converts textarea offsets', async () => {
    const { codePointOffset } = await import('./richText');
    expect(codePointOffset('a😀b', 3)).toBe(2);
  });
});
