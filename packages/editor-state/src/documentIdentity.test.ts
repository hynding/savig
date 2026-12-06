import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '@savig/engine';
import { store } from './store';
import { selectDocumentDirty } from './selectors';

const s = () => store.getState();
const addRect = () => s().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });

beforeEach(() => s().newProject());

it('the project the store starts with has no unsaved changes', async () => {
  vi.resetModules();
  const fresh = await import('./store');
  expect(selectDocumentDirty(fresh.store.getState())).toBe(false);
});

describe('document identity and unsaved changes', () => {
  it('a new project has no unsaved changes and no file', () => {
    expect(selectDocumentDirty(s())).toBe(false);
    expect(s().documentFile).toBeNull();
  });

  it('an edit makes it dirty; undoing back to the saved state makes it clean again', () => {
    addRect();
    expect(selectDocumentDirty(s())).toBe(true);
    s().undo();
    expect(selectDocumentDirty(s())).toBe(false);
  });

  it('a save records the file and clears the dirty flag until the next edit', () => {
    addRect();
    s().markDocumentSaved({ name: 'Film.savig', path: '/tmp/Film.savig' });
    expect(selectDocumentDirty(s())).toBe(false);
    expect(s().documentFile).toEqual({ name: 'Film.savig', path: '/tmp/Film.savig' });
    addRect();
    expect(selectDocumentDirty(s())).toBe(true);
  });

  it('marks the project that was written, not a later present', () => {
    addRect();
    const written = s().history.present;
    addRect();
    s().markDocumentSaved({ name: 'a.savig' }, written);
    expect(selectDocumentDirty(s())).toBe(true);
    s().undo();
    expect(selectDocumentDirty(s())).toBe(false);
  });

  it('opening from a file starts clean; a project with no file (template, recovery) starts unsaved', () => {
    s().setProject(createProject({ name: 'Opened' }), {}, { name: 'Opened.savig' });
    expect(selectDocumentDirty(s())).toBe(false);
    expect(s().documentFile?.name).toBe('Opened.savig');
    s().setProject(createProject({ name: 'Template' }));
    expect(selectDocumentDirty(s())).toBe(true);
    expect(s().documentFile).toBeNull();
  });

  it('New forgets the previous file', () => {
    s().markDocumentSaved({ name: 'x.savig' });
    s().newProject();
    expect(s().documentFile).toBeNull();
  });

  it('a cloud link counts as saved', () => {
    addRect();
    s().setCloudLink('row-1', '2026-12-06T00:00:00Z');
    expect(selectDocumentDirty(s())).toBe(false);
  });
});
