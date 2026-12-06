import { describe, expect, it } from 'vitest';
import { isBytes, sanitizeConfirm, sanitizeFilters, sanitizeSuggestedName } from './validate';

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
