import { beforeEach, expect, it } from 'vitest';
import { store } from '@savig/editor-state';
import { documentTabsVM, documentTitleVM } from './documentTitle';

const s = () => store.getState();
beforeEach(() => s().newProject());

it('names a new project by its project name, clean', () => {
  const vm = documentTitleVM(s());
  expect(vm.dirty).toBe(false);
  expect(vm.title).toBe(`${s().history.present.meta.name} — Savig`);
});

it('uses the file name without .savig and marks edits', () => {
  s().markDocumentSaved({ name: 'Film.savig' });
  expect(documentTitleVM(s()).title).toBe('Film — Savig');
  s().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
  expect(documentTitleVM(s())).toEqual({ name: 'Film', dirty: true, title: 'Film — Edited — Savig' });
});

it('lists document tabs with names, unsaved marks and the active one', () => {
  s().markDocumentSaved({ name: 'Film.savig' });
  s().addVectorShape('rect', { x: 0, y: 0, width: 5, height: 5 });
  s().newDocumentTab();
  const vm = documentTabsVM(s());
  expect(vm.map(({ name, dirty, active }) => ({ name, dirty, active }))).toEqual([
    { name: 'Film', dirty: true, active: false },
    { name: s().history.present.meta.name, dirty: false, active: true },
  ]);
  s().closeDocumentTab(s().activeDocumentId);
  expect(documentTabsVM(s())).toHaveLength(1);
});
