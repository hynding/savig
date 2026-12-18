import { describe, expect, it } from 'vitest';
import { DEFAULT_WORKSPACE, movePanel, normalizeWorkspace, nudgePanel, resizeWorkspace, togglePanel, workspaceViewModel } from './workspace';
import { store } from './store';

describe('workspace layout', () => {
  it('normalizes anything into one place per panel, missing panels back home, sizes clamped', () => {
    expect(normalizeWorkspace(null)).toEqual(DEFAULT_WORKSPACE);
    const w = normalizeWorkspace({ left: ['layers', 'layers', 'bogus', 'inspector'], right: ['layers', 'history'], hidden: ['timeline', 'history', 'nope'], leftWidth: 5, rightWidth: 'x', timelineHeight: 300.4 });
    expect(w.left).toEqual(['layers', 'inspector', 'library', 'swatches', 'outline']);
    expect(w.right).toEqual(['history']);
    expect(w.hidden).toEqual(['timeline']);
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
});
