import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { sanitizeCaptions } from './sanitizeCaptions';

describe('sanitizeCaptions', () => {
  it('keeps a well-formed track as is', () => {
    const p = { ...createProject(), captions: [{ id: 't', label: 'English', lang: 'en', default: true as const, cues: [{ start: 0, end: 1, text: 'Hi' }] }] };
    expect(sanitizeCaptions(p)).toBe(p);
  });
  it('drops bad cues, tracks and duplicates, and sorts cues', () => {
    const p = sanitizeCaptions({
      ...createProject(),
      captions: [
        { id: 't', label: '', lang: 'not a tag!', cues: [{ start: 2, end: 3, text: 'b' }, { start: 1, end: 0.5, text: 'bad' }, { start: 0, end: 1, text: 'a' }] },
        { id: 't', label: 'dup', cues: [{ start: 0, end: 1, text: 'x' }] },
        { id: 'empty', label: 'E', cues: [] },
      ],
    } as never);
    expect(p.captions).toEqual([{ id: 't', label: 'Captions', cues: [{ start: 0, end: 1, text: 'a' }, { start: 2, end: 3, text: 'b' }] }]);
    expect('captions' in sanitizeCaptions({ ...createProject(), captions: 'x' } as never)).toBe(false);
  });
});
