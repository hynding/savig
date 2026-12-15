import { describe, expect, it } from 'vitest';
import { createProject, type TextAsset } from '@savig/engine';
import { sanitizeRichText, sanitizeTextAssetRich } from './sanitizeRichText';
import { migrateProjectWithReport } from './migrate';

const text = (over: Record<string, unknown> = {}): TextAsset =>
  ({ id: 't', kind: 'text', name: 'T', content: 'Hello world', fontSize: 10, fill: '#000', ...over }) as TextAsset;

describe('sanitizeRichText', () => {
  it('leaves a plain text untouched (same object)', () => {
    const a = text();
    expect(sanitizeTextAssetRich(a)).toBe(a);
    const p = { ...createProject(), assets: [a] };
    expect(sanitizeRichText(p)).toBe(p);
  });
  it('keeps well-formed fields', () => {
    const a = text({ width: 80, align: 'justify', lineHeight: 1.4, paragraphSpacing: 6, bold: true, letterSpacing: 1, styles: [{ start: 0, end: 5, italic: true, fill: '#f00' }], breaks: [6] });
    expect(sanitizeTextAssetRich(a)).toEqual(a);
  });
  it('drops malformed values and clamps numbers', () => {
    const out = sanitizeTextAssetRich(
      text({ width: -5, align: 'middle', lineHeight: 99, bold: 'yes', letterSpacing: Infinity, styles: [{ start: 3, end: 1 }, { start: 0, end: 99, fontSize: -1, bold: true }, 'x'], breaks: [6] }),
    );
    expect(out.width).toBeUndefined();
    expect(out.align).toBeUndefined();
    expect(out.lineHeight).toBe(10);
    expect(out.bold).toBeUndefined();
    expect(out.letterSpacing).toBeUndefined();
    expect(out.styles).toEqual([{ start: 0, end: 11, bold: true }]);
    expect(out.breaks).toBeUndefined(); // breaks need a width
  });
  it('drops breaks that do not fit the content', () => {
    expect(sanitizeTextAssetRich(text({ width: 50, breaks: [20] })).breaks).toBeUndefined();
  });
  it('runs on load', () => {
    const p = { ...createProject(), assets: [text({ align: 'sideways' })] };
    const { project } = migrateProjectWithReport(p);
    expect((project.assets[0] as TextAsset).align).toBeUndefined();
  });
});

describe('sanitizeRichText fields', () => {
  it('keeps a valid field and drops a broken one', () => {
    expect(sanitizeTextAssetRich(text({ field: { kind: 'input', variable: 'name', maxChars: 5 } })).field).toEqual({ kind: 'input', variable: 'name', maxChars: 5 });
    expect(sanitizeTextAssetRich(text({ field: { kind: 'input' } })).field).toBeUndefined();
    expect(sanitizeTextAssetRich(text({ field: { kind: 'dynamic', restrict: 'z-a' } })).field).toBeUndefined();
  });
});
