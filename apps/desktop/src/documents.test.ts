import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { addRecent, findDocumentArg, GrantedPaths, parseRecent, removeRecent } from './documents';

const abs = (p: string) => path.resolve('/docs', p);

describe('recent files', () => {
  it('puts the newest first, drops duplicates and caps the list', () => {
    let list: string[] = [];
    for (let i = 0; i < 12; i++) list = addRecent(list, abs(`f${i}.savig`));
    expect(list).toHaveLength(10);
    expect(list[0]).toBe(abs('f11.savig'));
    list = addRecent(list, abs('f5.savig'));
    expect(list[0]).toBe(abs('f5.savig'));
    expect(list.filter((p) => p === abs('f5.savig'))).toHaveLength(1);
    expect(removeRecent(list, abs('f5.savig'))).not.toContain(abs('f5.savig'));
  });

  it('parses the stored list defensively', () => {
    expect(parseRecent(JSON.stringify([abs('a.savig'), 'relative.savig', 3, null]))).toEqual([abs('a.savig')]);
    expect(parseRecent('{"not":"a list"}')).toEqual([]);
    expect(parseRecent('garbage')).toEqual([]);
  });
});

describe('findDocumentArg', () => {
  it('finds a .savig argument and ignores flags', () => {
    expect(findDocumentArg(['/app/Savig', '--no-sandbox', abs('Film.savig')])).toBe(abs('Film.savig'));
    expect(findDocumentArg(['/app/Savig', '--flag=x.savig'])).toBeNull();
    expect(findDocumentArg(['/app/Savig', abs('picture.png')])).toBeNull();
  });
});

describe('GrantedPaths', () => {
  it('allows only granted absolute paths', () => {
    const g = new GrantedPaths();
    g.grant(abs('a.savig'));
    expect(g.has(abs('a.savig'))).toBe(true);
    expect(g.has(abs('b.savig'))).toBe(false);
    expect(g.has('a.savig')).toBe(false);
    expect(g.has(path.join(abs('x'), '..', 'a.savig'))).toBe(true); // same file, normalized
  });
});
