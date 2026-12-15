// Filter presets (spec 2026-12-15-filter-presets): store verbs.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject } from '@savig/engine';
import { selectActiveObjects } from './selectors';

const st = () => store.getState();
const byId = (id: string) => selectActiveObjects(st()).find((o) => o.id === id)!;
const rect = (x = 0) => {
  st().addVectorShape('rect', { x, y: 0, width: 10, height: 10 });
  return st().selectedObjectId!;
};

beforeEach(() => {
  st().setProject(createProject());
  st().setFilterPresetLibrary([]);
});

describe('filter preset verbs', () => {
  it('saves the selected stack to the library (outside undo history)', () => {
    const id = rect();
    expect(st().saveFilterPreset('none')).toBeNull(); // no filters yet
    st().addFilter('glow');
    const before = st().history.past.length;
    const pid = st().saveFilterPreset('Halo')!;
    expect(pid).toMatch(/^custom-/);
    expect(st().filterPresetLibrary).toEqual([{ id: pid, name: 'Halo', filters: [{ kind: 'glow', params: { blur: 6, strength: 1.5, opacity: 1 }, color: '#ffcc00' }] }]);
    expect(st().history.past.length).toBe(before);
    expect(byId(id).filters).toHaveLength(1);
  });

  it('applies to every selected unlocked object in one undo step', () => {
    const a = rect(0);
    const b = rect(20);
    const c = rect(40);
    st().toggleObjectLock(c);
    st().selectObjects([a, b, c]);
    const before = st().history.past.length;
    expect(st().applyFilterPreset('builtin-neon')).toBe(2);
    expect(st().history.past.length).toBe(before + 1);
    expect(byId(a).filters!.map((f) => f.kind)).toEqual(['glow', 'glow']);
    expect(byId(b).filters!.map((f) => f.kind)).toEqual(['glow', 'glow']);
    expect(byId(c).filters).toBeUndefined();
    st().selectObjects([a]);
    st().applyFilterPreset('builtin-soft-shadow', 'append');
    expect(byId(a).filters!.map((f) => f.kind)).toEqual(['glow', 'glow', 'dropShadow']);
    st().applyFilterPreset('builtin-embossed');
    expect(byId(a).filters!.map((f) => f.kind)).toEqual(['bevel']);
    st().undo();
    expect(byId(a).filters).toHaveLength(3);
    expect(st().applyFilterPreset('missing')).toBe(0);
  });

  it('rename, delete, pack export and import', () => {
    rect();
    st().addFilter('blur');
    const pid = st().saveFilterPreset('Soft')!;
    st().renameFilterPreset(pid, '  Softer ');
    expect(st().filterPresetLibrary[0].name).toBe('Softer');
    st().renameFilterPreset(pid, '   ');
    expect(st().filterPresetLibrary[0].name).toBe('Softer');
    const pack = JSON.parse(JSON.stringify(st().filterPresetPack('P')));
    st().deleteFilterPreset(pid);
    expect(st().filterPresetLibrary).toEqual([]);
    expect(st().importFilterPresetPack(pack)).toEqual({ added: 1, skipped: 0 });
    expect(st().importFilterPresetPack(pack)).toEqual({ added: 0, skipped: 1 });
    expect(() => st().importFilterPresetPack({})).toThrow();
  });
});
