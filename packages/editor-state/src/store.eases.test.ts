// Roadmap 18: saved eases in the store.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject } from '@savig/engine';

const st = () => store.getState();
const curve = { type: 'cubicBezier', p1: 0.2, p2: 0.9, p3: 0.4, p4: 1 } as const;

beforeEach(() => st().setProject(createProject()));

describe('saved eases', () => {
  it('save and delete are one undo step each', () => {
    st().saveEase('Snappy', curve);
    expect(st().history.present.eases).toEqual([{ id: expect.any(String), name: 'Snappy', easing: curve }]);
    const id = st().history.present.eases![0].id;
    st().deleteEase(id);
    expect(st().history.present.eases).toBeUndefined();
    st().undo();
    expect(st().history.present.eases![0].id).toBe(id);
  });

  it('an empty name is refused with a toast', () => {
    const before = st().history.present;
    st().saveEase('  ', curve);
    expect(st().history.present).toBe(before);
    expect(st().toasts[0]?.message).toMatch(/name/);
  });
});
