import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { addCaptions, removeCaptions } from './captions';
import { describeProject } from './describe';
import { validateProject } from './validate';

const SRT = '1\n00:00:00,500 --> 00:00:01,500\nHello\n\n2\n00:01:00,000 --> 00:01:02,000\nLate\n';

describe('addCaptions / removeCaptions (roadmap 19)', () => {
  it('adds tracks, moves the default, describes and validates them', () => {
    const base = createProject();
    const added = addCaptions({ ...base, meta: { ...base.meta, durationMode: 'manual', duration: 5 } }, SRT, { label: 'English', lang: 'en', id: 'en' });
    let p = added.project;
    expect(added.trackId).toBe('en');
    expect(p.captions![0].cues).toHaveLength(2);
    ({ project: p } = addCaptions(p, SRT, { label: 'Deutsch', lang: 'de', id: 'de', default: true }));
    expect(p.captions!.map((t) => [t.id, t.default ?? false])).toEqual([['en', false], ['de', true]]);
    expect(describeProject(p)).toContain('Captions "Deutsch" (de, de, default): 2 cue(s), 0.5s-62s');
    expect(validateProject(p).filter((i) => i.code === 'caption-after-end')).toHaveLength(2); // one warning per track (the late cue)
    p = removeCaptions(p, 'en');
    expect(p.captions!.map((t) => t.id)).toEqual(['de']);
    expect('captions' in removeCaptions(p)).toBe(false);
  });

  it('rejects bad input', () => {
    expect(() => addCaptions(createProject(), 'nope')).toThrow(/No captions/);
    expect(() => addCaptions(createProject(), SRT, { lang: 'english please' })).toThrow(/language tag/);
    expect(() => removeCaptions(createProject(), 'x')).toThrow(/no caption track/);
  });
});
