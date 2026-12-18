import { describe, expect, it } from 'vitest';
import { DEFAULT_WORKSPACE, deleteNamedWorkspace, matchingWorkspace, MAX_SAVED_WORKSPACES, movePanel, normalizeSavedWorkspaces, normalizeWorkspace, nudgePanel, resizeWorkspace, saveNamedWorkspace, togglePanel, WORKSPACE_PRESETS, workspaceViewModel } from './workspace';
import { store } from './store';

describe('workspace layout', () => {
  it('normalizes anything into one place per panel, missing panels back home, sizes clamped', () => {
    expect(normalizeWorkspace(null)).toEqual(DEFAULT_WORKSPACE);
    const w = normalizeWorkspace({ left: ['layers', 'layers', 'bogus', 'inspector'], right: ['layers', 'history'], hidden: ['timeline', 'history', 'nope'], leftWidth: 5, rightWidth: 'x', timelineHeight: 300.4 });
    expect(w.left).toEqual(['layers', 'inspector', 'library', 'swatches', 'outline']);
    expect(w.right).toEqual(['history']);
    expect(w.hidden).toEqual(['timeline', 'history']); // hidden side panels keep their column
    expect([w.leftWidth, w.rightWidth, w.timelineHeight]).toEqual([140, 260, 300]);
  });

  it('toggles, moves, nudges and resizes', () => {
    let w = togglePanel(DEFAULT_WORKSPACE, 'library');
    expect(w.hidden).toEqual(['library']);
    expect(w.left).toContain('library'); // keeps its place
    w = movePanel(w, 'library', 'right', 0);
    expect(w).toMatchObject({ right: ['library', 'inspector'], hidden: [] });
    w = nudgePanel(w, 'library', 1);
    expect(w.right).toEqual(['inspector', 'library']);
    expect(nudgePanel(w, 'library', 1)).toBe(w);
    expect(resizeWorkspace(w, 'rightWidth', 9999).rightWidth).toBe(640);
  });

  it('the view model collapses empty columns and keeps the default untouched', () => {
    expect(workspaceViewModel(DEFAULT_WORKSPACE)).toMatchObject({ isDefault: true, timelineRow: null, columns: '220px 1fr 260px' });
    const bare = workspaceViewModel(togglePanel(movePanel(DEFAULT_WORKSPACE, 'inspector', 'left'), 'timeline'));
    expect(bare).toMatchObject({ right: [], timeline: false, columns: '220px 1fr 0px', timelineRow: '0px', isDefault: false });
  });

  it('store actions keep the layout well-formed and survive newProject', () => {
    const st = () => store.getState();
    st().setWorkspace({ left: ['inspector'], hidden: ['timeline'] });
    expect(st().workspace.left[0]).toBe('inspector');
    st().newProject();
    expect(st().workspace.hidden).toEqual(['timeline']);
    st().resetWorkspace();
    expect(st().workspace).toEqual(DEFAULT_WORKSPACE);
  });

  it('a hidden side panel stays hidden through normalize (a reload)', () => {
    const w = togglePanel(DEFAULT_WORKSPACE, 'swatches');
    expect(normalizeWorkspace(JSON.parse(JSON.stringify(w)))).toEqual(w);
  });
});

describe('workspace presets and saved layouts', () => {
  it('every preset is already normalized; Essentials is the default', () => {
    for (const p of WORKSPACE_PRESETS) expect(normalizeWorkspace(p.layout)).toEqual(p.layout);
    expect(WORKSPACE_PRESETS[0]).toMatchObject({ id: 'essentials', layout: DEFAULT_WORKSPACE });
    expect(new Set(WORKSPACE_PRESETS.map((p) => p.id)).size).toBe(WORKSPACE_PRESETS.length);
  });

  it('saves by name (replacing case-insensitively), deletes and matches', () => {
    const minimal = WORKSPACE_PRESETS.find((p) => p.id === 'minimal')!.layout;
    let list = saveNamedWorkspace([], '  My   layout ', minimal);
    expect(list).toEqual([{ name: 'My layout', layout: minimal }]);
    expect(saveNamedWorkspace(list, '   ', DEFAULT_WORKSPACE)).toEqual(list);
    const wide = resizeWorkspace(DEFAULT_WORKSPACE, 'leftWidth', 400);
    list = saveNamedWorkspace(list, 'MY LAYOUT', wide);
    expect(list).toEqual([{ name: 'MY LAYOUT', layout: wide }]);
    expect(matchingWorkspace(wide, list)).toEqual({ kind: 'saved', name: 'MY LAYOUT' });
    expect(matchingWorkspace(minimal, list)).toMatchObject({ kind: 'preset', id: 'minimal' });
    expect(matchingWorkspace(resizeWorkspace(wide, 'leftWidth', 300), list)).toBeNull();
    expect(deleteNamedWorkspace(list, 'my layout')).toEqual([]);
  });

  it('normalizes a stored list: names required and unique, layouts cleaned, capped', () => {
    const list = normalizeSavedWorkspaces([{ name: 'A', layout: { leftWidth: 1 } }, { name: 'a' }, { layout: {} }, null, 'x', { name: 'B', layout: null }]);
    expect(list.map((w) => w.name)).toEqual(['A', 'B']);
    expect(list[0].layout.leftWidth).toBe(140);
    expect(normalizeSavedWorkspaces({})).toEqual([]);
    const many = Array.from({ length: MAX_SAVED_WORKSPACES + 5 }, (_, i) => ({ name: `w${i}`, layout: {} }));
    expect(normalizeSavedWorkspaces(many)).toHaveLength(MAX_SAVED_WORKSPACES);
  });

  it('store actions apply presets and saved layouts', () => {
    const st = () => store.getState();
    st().applyWorkspacePreset('animator');
    expect(st().workspace.timelineHeight).toBe(360);
    st().applyWorkspacePreset('nope');
    expect(st().workspace.timelineHeight).toBe(360);
    st().saveWorkspaceAs('Tall');
    st().resetWorkspace();
    st().applySavedWorkspace('tall');
    expect(st().workspace.timelineHeight).toBe(360);
    st().deleteSavedWorkspace('Tall');
    expect(st().savedWorkspaces).toEqual([]);
    st().setSavedWorkspaces([{ name: 'X', layout: {} }]);
    expect(st().savedWorkspaces).toEqual([{ name: 'X', layout: DEFAULT_WORKSPACE }]);
    st().setSavedWorkspaces([]);
    st().resetWorkspace();
  });
});
