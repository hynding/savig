import { describe, expect, it } from 'vitest';
import { DEFAULT_WORKSPACE, movePanel, resizeWorkspace, saveNamedWorkspace, togglePanel } from '@savig/editor-state';
import { parseWorkspaceLayoutValue, workspaceDialogViewModel } from './workspace';
import { COMMANDS } from '../commands/registry';

describe('workspace dialog view model', () => {
  it('lists every panel in column order with move limits', () => {
    const vm = workspaceDialogViewModel(DEFAULT_WORKSPACE);
    expect(vm.rows.map((r) => r.id)).toEqual(['library', 'swatches', 'layers', 'outline', 'history', 'inspector', 'timeline']);
    expect(vm.rows[0]).toMatchObject({ title: 'Library', column: 'left', canMoveUp: false, canMoveDown: true });
    expect(vm.rows.at(-1)).toMatchObject({ column: null, visible: true });
    expect(vm.isDefault).toBe(true);
    const moved = workspaceDialogViewModel(togglePanel(movePanel(DEFAULT_WORKSPACE, 'layers', 'right', 0), 'timeline'));
    expect(moved.rows.find((r) => r.id === 'layers')).toMatchObject({ column: 'right', canMoveUp: false, canMoveDown: true });
    expect(moved.rows.at(-1)!.visible).toBe(false);
  });

  it('registers Window commands for every panel, every preset, the dialog and reset', () => {
    const ids = COMMANDS.filter((c) => c.category === 'Window').map((c) => c.id);
    expect(ids).toEqual(['window.panel.library', 'window.panel.swatches', 'window.panel.layers', 'window.panel.outline', 'window.panel.history', 'window.panel.inspector', 'window.panel.timeline', 'window.preset.essentials', 'window.preset.animator', 'window.preset.designer', 'window.preset.minimal', 'window.workspace', 'window.resetWorkspace']);
  });

  it('lists presets then saved layouts and marks the current one', () => {
    const wide = resizeWorkspace(DEFAULT_WORKSPACE, 'rightWidth', 400);
    const saved = saveNamedWorkspace([], 'Wide', wide);
    expect(workspaceDialogViewModel(DEFAULT_WORKSPACE, saved)).toMatchObject({ current: 'preset:essentials', saved: ['Wide'] });
    const vm = workspaceDialogViewModel(wide, saved);
    expect(vm.layouts.map((l) => l.value)).toEqual(['preset:essentials', 'preset:animator', 'preset:designer', 'preset:minimal', 'saved:Wide']);
    expect(vm.current).toBe('saved:Wide');
    expect(workspaceDialogViewModel(resizeWorkspace(wide, 'rightWidth', 300), saved).current).toBe('');
    expect(parseWorkspaceLayoutValue('saved:a:b')).toEqual({ kind: 'saved', key: 'a:b' });
    expect(parseWorkspaceLayoutValue('')).toBeNull();
  });
});
