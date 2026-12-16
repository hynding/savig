import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject } from '@savig/engine';
import { sanitizeA11y } from './sanitizeA11y';

const withA11y = (a11y: unknown) => ({ ...createProject(), objects: [{ ...createSceneObject('x', { id: 'o' }), a11y } as never] });

describe('sanitizeA11y', () => {
  it('keeps well-formed fields and returns the same project', () => {
    const p = withA11y({ name: 'Play', description: 'Starts the show', tabIndex: 2, hidden: true });
    expect(sanitizeA11y(p)).toBe(p);
  });
  it('drops bad fields and empty records', () => {
    const p = sanitizeA11y(withA11y({ name: '  Go  ', tabIndex: 1.5, hidden: 'yes', extra: 1 }));
    expect(p.objects[0].a11y).toEqual({ name: 'Go' });
    expect('a11y' in sanitizeA11y(withA11y({ name: '' })).objects[0]).toBe(false);
    expect('a11y' in sanitizeA11y(withA11y('nope')).objects[0]).toBe(false);
  });
});
