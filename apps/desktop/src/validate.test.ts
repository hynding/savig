import { describe, expect, it } from 'vitest';
import { isBytes, sanitizeBackupName, sanitizeConfirm, sanitizeFilters, sanitizeSuggestedName } from './validate';

describe('sanitizeFilters', () => {
  it('keeps well-formed filters', () => {
    expect(sanitizeFilters([{ name: 'Savig project', extensions: ['savig'] }])).toEqual([{ name: 'Savig project', extensions: ['savig'] }]);
  });
  it('drops bad extensions and malformed entries, falling back to All Files', () => {
    expect(sanitizeFilters([{ name: 'x', extensions: ['../etc', 'a b', 5] }, null, 'nope'])).toEqual([{ name: 'All Files', extensions: ['*'] }]);
    expect(sanitizeFilters(undefined)).toEqual([{ name: 'All Files', extensions: ['*'] }]);
  });
});

describe('sanitizeSuggestedName', () => {
  it('strips folders and unsafe characters', () => {
    expect(sanitizeSuggestedName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeSuggestedName('C:\\Users\\x\\My "Film".savig')).toBe('My Film.savig');
    expect(sanitizeSuggestedName('a\u0000b.svg')).toBe('ab.svg');
  });
  it('never returns an empty or dot name', () => {
    expect(sanitizeSuggestedName('')).toBe('Untitled');
    expect(sanitizeSuggestedName('..')).toBe('Untitled');
    expect(sanitizeSuggestedName(42)).toBe('Untitled');
  });
});

describe('isBytes / sanitizeConfirm', () => {
  it('accepts only Uint8Array bytes', () => {
    expect(isBytes(new Uint8Array(1))).toBe(true);
    expect(isBytes([1, 2])).toBe(false);
    expect(isBytes('x')).toBe(false);
  });
  it('fills defaults and clamps text', () => {
    expect(sanitizeConfirm({ message: 'Replace?' })).toEqual({ message: 'Replace?', detail: '', confirmLabel: 'OK', cancelLabel: 'Cancel' });
    expect(sanitizeConfirm(null).message).toBe('Are you sure?');
    expect(sanitizeConfirm({ message: 'x', confirmLabel: 'y'.repeat(100) }).confirmLabel).toHaveLength(40);
  });
});

describe('sanitizeBackupName', () => {
  it('keeps a bare .savig file name', () => {
    expect(sanitizeBackupName('Film.v12.savig')).toBe('Film.v12.savig');
  });
  it('refuses folders, other extensions, dot-files and non-strings', () => {
    for (const bad of ['../Film.savig', 'a/b.savig', 'a\\b.savig', 'Film.txt', '.savig', '.hidden.savig', 'C:Film.savig', 7, null, `${'x'.repeat(220)}.savig`]) {
      expect(sanitizeBackupName(bad)).toBeNull();
    }
  });
});
