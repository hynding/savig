// Filter presets (spec 2026-12-15-filter-presets): the Inspector picker view-model.
import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '@savig/editor-state';
import { createProject } from '@savig/engine';
import { filterPresetsViewModel } from './filterPresets';

const st = () => store.getState();

beforeEach(() => {
  st().setProject(createProject());
  st().setFilterPresetLibrary([{ id: 'm', name: 'Mine', filters: [{ kind: 'glow', params: {} }, { kind: 'bevel', params: {} }] }]);
});

describe('filterPresetsViewModel', () => {
  it('lists built-ins and my presets with summaries; save/apply follow the selection', () => {
    let vm = filterPresetsViewModel(st());
    expect(vm.builtins.find((p) => p.id === 'builtin-neon')).toEqual({ id: 'builtin-neon', name: 'Neon', summary: 'Glow + Glow', builtin: true });
    expect(vm.mine).toEqual([{ id: 'm', name: 'Mine', summary: 'Glow + Bevel', builtin: false }]);
    expect(vm.canApply).toBe(false);
    expect(vm.canSave).toBe(false);
    st().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    vm = filterPresetsViewModel(st());
    expect(vm.canApply).toBe(true);
    expect(vm.canSave).toBe(false);
    st().addFilter('blur');
    expect(filterPresetsViewModel(st()).canSave).toBe(true);
    st().toggleObjectLock(st().selectedObjectId!);
    expect(filterPresetsViewModel(st()).canApply).toBe(false);
  });
});
