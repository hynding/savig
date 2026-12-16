import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import type { Project } from '@savig/engine';
import { sanitizeEases } from './sanitizeEases';
import { migrateProject } from './migrate';

const curve = { type: 'cubicBezier', p1: 0.2, p2: 0.9, p3: 0.4, p4: 1 } as const;

describe('sanitizeEases', () => {
  it('leaves a project without eases alone', () => {
    const p = createProject();
    expect(sanitizeEases(p)).toBe(p);
  });

  it('keeps good entries, drops bad ones and duplicate ids or names', () => {
    const p = { ...createProject(), eases: [
      { id: 'a', name: 'Snap', easing: curve },
      { id: 'a', name: 'Other', easing: curve },
      { id: 'b', name: 'SNAP', easing: curve },
      { id: 'c', name: 'Bad', easing: { ...curve, p1: 9 } },
      { id: 'd', name: 'Fine', easing: curve, extra: '<script>' },
      'junk',
    ] } as unknown as Project;
    const out = sanitizeEases(p);
    expect(out.eases).toEqual([{ id: 'a', name: 'Snap', easing: curve }, { id: 'd', name: 'Fine', easing: curve }]);
  });

  it('removes a field with nothing usable, through the loader too', () => {
    const p = { ...createProject(), eases: 'x' } as unknown as Project;
    expect('eases' in sanitizeEases(p)).toBe(false);
    expect('eases' in migrateProject(p)).toBe(false);
  });

  it('returns the same project when everything is clean', () => {
    const p = { ...createProject(), eases: [{ id: 'a', name: 'Snap', easing: curve }] } as Project;
    expect(sanitizeEases(p)).toBe(p);
  });
});
